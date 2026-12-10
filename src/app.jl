#!/usr/bin/env julia
# ═══════════════════════════════════════════════════════════════════════
# FlootyTypst - WebUI Application
#
# WebUI setup and JavaScript event handling.
# ═══════════════════════════════════════════════════════════════════════

using WebUI
using FlootyWebSockets
using Dates
using Base64

const ASSETS_DIR = Ref{String}("")

function __init__()
    src_dir = @__DIR__
    pkg_dir = dirname(src_dir)
    ASSETS_DIR[] = joinpath(pkg_dir, "assets")
end

export launch_editor

# ═══════════════════════════════════════════════════════════════════════
# JavaScript Event Handling
# ═══════════════════════════════════════════════════════════════════════

"""
    handle_js_event(json_str::String)

Handle events from the JavaScript frontend. Dispatches to appropriate action handlers.
"""
function handle_js_event(json_str::String)
    state = get_editor_state()
    
    try
        data = JSON3.read(json_str)
        event_type = get(data, "type", "")
        
        @info "JS Event: $event_type"
        
        # Chat/Session events
        if event_type == "send_message"
            content = get(data, "content", "")
            attachments = get(data, "attachments", [])
            !isempty(content) && send_chat_message!(state, content; attachments=attachments)
        elseif event_type == "send_message_with_slash"
            content = get(data, "content", "")
            command = get(data, "command", "")
            args = get(data, "args", "")
            
            if !isempty(command)
                processed = process_slash_command(state, command, args)
                send_chat_message!(state, processed)
            else
                !isempty(content) && send_chat_message!(state, content)
            end
        elseif event_type == "new_session"
            create_session!(state, get(data, "name", "New Session"))
        elseif event_type == "switch_session"
            sid = get(data, "session_id", "")
            !isempty(sid) && switch_session!(state, sid)
        elseif event_type == "close_session"
            sid = get(data, "session_id", "")
            !isempty(sid) && close_session!(state, sid)
        elseif event_type == "tool_response"
            confirm_tool_call!(state, get(data, "approved", false))
        elseif event_type == "connect"
            @async connect_to_server!(state; 
                host=get(data, "host", state.host),
                port=get(data, "port", state.port))
        elseif event_type == "request_models"
            request_models!(state, get(data, "provider", "ollama"))
        elseif event_type == "set_model"
            model = get(data, "model", "")
            !isempty(model) && set_model!(state, model, get(data, "provider", "ollama"))
        elseif event_type == "interrupt"
            interrupt_streaming!(state)
        elseif event_type == "list_files"
            path = get(data, "path", "")
            list_files!(state, path)
        elseif event_type == "get_diff"
            path = get(data, "path", "")
            old_content = get(data, "old_content", "")
            new_content = get(data, "new_content", "")
            if !isempty(path) && !isempty(new_content)
                try
                    diff = generate_diff(old_content, new_content, path)
                    return JSON3.write(Dict("success" => true, "diff" => diff))
                catch e
                    return JSON3.write(Dict("success" => false, "error" => string(e)))
                end
            else
                return JSON3.write(Dict("success" => false, "error" => "Missing path or content"))
            end
        elseif event_type == "read_file"
            path = get(data, "path", "")
            if !isempty(path)
                try
                    if isfile(path)
                        content = read(path, String)
                        return JSON3.write(Dict("success" => true, "content" => content, "exists" => true))
                    else
                        return JSON3.write(Dict("success" => true, "content" => "", "exists" => false))
                    end
                catch e
                    return JSON3.write(Dict("success" => false, "error" => string(e)))
                end
            end
        elseif event_type == "read_file_for_attachment"
            path = get(data, "path", "")
            if !isempty(path)
                return read_file_for_attachment(path)
            else
                return JSON3.write(Dict("success" => false, "error" => "No path provided"))
            end
        elseif event_type == "document_change"
            content = get(data, "content", "")
            set_document_content!(state, content)
        elseif event_type == "cursor_change"
            state.document.cursor_position = get(data, "position", 1)
            state.document.selection_start = get(data, "selectionStart", 1)
            state.document.selection_end = get(data, "selectionEnd", 1)
        elseif event_type == "save_document"
            filepath = get(data, "filepath", state.document.path)
            save_document!(state, filepath)
        elseif event_type == "load_document"
            filepath = get(data, "filepath", "")
            !isempty(filepath) && load_document!(state, filepath)
        elseif event_type == "compile_typst"
            compile_typst!(state)
        elseif event_type == "pdf_zoom"
            state.pdf_preview.zoom = get(data, "zoom", 1.0)
        elseif event_type == "pdf_page"
            state.pdf_preview.page = get(data, "page", 1)
        elseif event_type == "create_project"
            name = get(data, "name", "")
            path = get(data, "path", pwd())
            !isempty(name) && create_new_project!(state, name, path)
        elseif event_type == "open_project"
            path = get(data, "path", "")
            if !isempty(path) && isdir(path)
                change_workspace!(state, path)
                main_file = joinpath(path, "main.typ")
                isfile(main_file) && load_document!(state, main_file)
            end
        elseif event_type == "refresh_workspace"
            refresh_workspace!(state)
        elseif event_type == "switch_tab"
            state.right_panel_tab = get(data, "tab", "chat")
        elseif event_type == "toggle_pane"
            pane = get(data, "pane", "")
            if pane == "editor"
                state.editor_visible = !state.editor_visible
            elseif pane == "preview"
                state.preview_visible = !state.preview_visible
            elseif pane == "chat"
                state.chat_visible = !state.chat_visible
            elseif pane == "sidebar"
                state.sidebar_visible = !state.sidebar_visible
            end
        elseif event_type == "update_theme"
            for (k, v) in get(data, "settings", Dict())
                state.theme_settings[k] = v
            end
        elseif event_type == "set_auto_compile"
            state.auto_compile = get(data, "enabled", true)
        elseif event_type == "set_auto_save"
            state.auto_save = get(data, "enabled", true)
        end
        
        return JSON3.write(Dict("status" => "ok"))
    catch e
        @error "JS event error" error=e
        return JSON3.write(Dict("status" => "error", "error" => string(e)))
    end
end

"""
    handle_appEvent(e)

WebUI event handler for JavaScript callbacks.
"""
function handle_appEvent(e)
    try
        ptr = WebUI.webui_interface_get_string_at(e.window, e.event_number, 0)
        json_str = ptr == C_NULL ? "" : unsafe_string(ptr)
        response = !isempty(json_str) ? handle_js_event(json_str) : JSON3.write(Dict("status" => "ok"))
        WebUI.webui_interface_set_response(e.window, e.event_number, response)
    catch err
        @error "Event handler error" error=err
        WebUI.webui_interface_set_response(e.window, e.event_number, 
            "{\"status\":\"error\",\"error\":\"$(string(err))\"}")
    end
end

# ═══════════════════════════════════════════════════════════════════════
# Application Launch
# ═══════════════════════════════════════════════════════════════════════

"""
    launch_editor(; host::String="localhost", port::Int=8081, use_chrome::Bool=Sys.isapple())

Launch the FlootyTypst WebUI application.
"""
function launch_editor(; host::String="localhost", port::Int=8081, use_chrome::Bool=Sys.isapple())
    @info "Starting FlootyTypst Research Editor"
    @info "Connecting to FlootyCore at $host:$port"
    
    if Sys.isapple() && !use_chrome
        chrome = WebUI.enum_get(WebUI.webui_browser, :chrome)
        if WebUI.webui_browser_exist(UInt32(chrome))
            @info "macOS detected - using Chrome for better compatibility"
            use_chrome = true
        end
    end
    
    if !isdir(ASSETS_DIR[])
        @warn "Assets directory not found at $(ASSETS_DIR[]), creating..."
        mkpath(ASSETS_DIR[])
    end
    
    WebUI.webui_set_config(WebUI.enum_get(WebUI.webui_config, :multi_client), true)
    
    window = WebUI.webui_new_window()
    WebUI.webui_set_size(window, 1920, 1200)
    WebUI.webui_set_root_folder(window, ASSETS_DIR[])
    
    WebUI.webui_bind(window, "sendToJulia", handle_appEvent)
    
    reset_editor_state!()
    state = get_editor_state()
    state.window = window
    state.host = host
    state.port = port
    
    @info "[App] Starting connection and UI update loop..."
    
    @async connect_to_server!(state; host=host, port=port)
    
    if use_chrome
        chrome = WebUI.enum_get(WebUI.webui_browser, :chrome)
        if WebUI.webui_browser_exist(UInt32(chrome))
            WebUI.webui_set_custom_parameters(window, "--remote-debugging-port=9222")
            WebUI.webui_show_browser(window, "index.html", chrome)
        else
            @warn "Chrome not found, using default browser"
            WebUI.webui_show(window, "index.html")
        end
    else
        WebUI.webui_show(window, "index.html")
    end
    
    @info "[App] Editor window opened"
    
    sleep(0.5)
    @async poll_and_update(state)
    
    @info "[App] Entering main event loop..."
    WebUI.webui_wait()
    
    @info "[App] Closing editor..."
    disconnect_from_server!(state)
    WebUI.webui_destroy(window)
    state.window = 0
    
    @info "[App] Goodbye!"
end

"""
    poll_and_update(state::TypstEditorState)

Background task to periodically update the UI when state changes.
"""
function poll_and_update(state::TypstEditorState)
    last_content = ""
    last_session_id = nothing
    
    while state.window != 0
        try
            # Check if content changed
            if state.document.content != last_content
                last_content = state.document.content
                update_editor_ui(state)
            end
            
            # Check if session changed
            if state.current_session_id != last_session_id
                last_session_id = state.current_session_id
                request_messages!(state)
            end
            
            # Auto-save if enabled and modified
            if state.auto_save && state.document.modified && !isempty(state.document.path)
                elapsed = now() - state.last_auto_save
                if elapsed > Second(state.auto_save_interval)
                    save_document!(state, state.document.path)
                    state.last_auto_save = now()
                end
            end
            
        catch e
            @debug "Poll update error" error=e
        end
        
        sleep(0.1)
    end
end
