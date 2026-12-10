#!/usr/bin/env julia
# ═══════════════════════════════════════════════════════════════════════
# FlootyTypst - Actions
#
# Functions that send requests to FlootyCore via WebSocket.
# These are user-initiated actions that trigger protocol messages.
# ═══════════════════════════════════════════════════════════════════════

using FlootyWebSockets
using Dates
using JSON3

export connect_to_server!, disconnect_from_server!,
       create_session!, switch_session!, close_session!,
       send_chat_message!, request_messages!, request_models!,
       set_model!, save_sessions!, delete_message!, edit_message!,
       confirm_tool_call!, interrupt_streaming!, edit_and_regenerate!,
       refresh_workspace!, add_activity!, list_files!, read_file_for_attachment,
       generate_diff

# ═══════════════════════════════════════════════════════════════════════
# Connection Management
# ═══════════════════════════════════════════════════════════════════════

"""
    connect_to_server!(state::TypstEditorState; host=nothing, port=nothing)

Establish WebSocket connection to FlootyCore asynchronously.
"""
function connect_to_server!(state::TypstEditorState; host::Union{String,Nothing}=nothing, port::Union{Int,Nothing}=nothing)
    try
        if state.client !== nothing
            disconnect_from_server!(state)
        end
        
        target_host = host !== nothing ? host : state.host
        target_port = port !== nothing ? port : state.port
        
        @info "[connect_to_server!] Starting connection to $target_host:$target_port"
        
        handler = TypstProtocolHandler()
        state.client = WebSocketClient(handler; host=target_host, port=target_port)
        state.host = target_host
        state.port = target_port
        state.connection_status = "Connecting..."
        
        connect!(state.client)
        
        add_activity!(state, "Connecting to server...")
        
        @info "[connect_to_server!] Connection started asynchronously"
        return true
    catch e
        @error "[connect_to_server!] Connection failed" error=e
        state.connection_status = "Connection failed"
        set_status!(state, "Failed to connect: $e")
        add_activity!(state, "Connection failed: $e")
        return false
    end
end

"""
    disconnect_from_server!(state::TypstEditorState)

Close WebSocket connection to FlootyCore.
"""
function disconnect_from_server!(state::TypstEditorState)
    if state.client !== nothing
        disconnect!(state.client)
        state.client = nothing
    end
    set_connected!(state, false)
    set_status!(state, "Disconnected from server")
    add_activity!(state, "Disconnected from server")
end

"""
    ping_server(state::TypstEditorState)

Send a ping to check server connectivity.
"""
function ping_server(state::TypstEditorState)
    if state.client === nothing || !state.connected
        return false
    end
    send_request(state.client, PingRequest("ping", now()))
    return true
end

# ═══════════════════════════════════════════════════════════════════════
# Session Actions
# ═══════════════════════════════════════════════════════════════════════

function create_session!(state::TypstEditorState, name::String="New Session"; 
                         provider::String="ollama", model::String="")
    if state.client === nothing || !state.connected
        set_status!(state, "Not connected to server")
        return false
    end
    
    model_to_use = isempty(model) ? state.current_model : model
    
    send_request(state.client, CreateSessionRequest("create_session", name, provider, model_to_use, now()))
    add_activity!(state, "Creating new session: $name")
    return true
end

function switch_session!(state::TypstEditorState, session_id::String)
    if state.client === nothing || !state.connected
        return false
    end
    
    send_request(state.client, SwitchSessionRequest("switch_session", session_id, now()))
    add_activity!(state, "Switching session...")
    return true
end

function close_session!(state::TypstEditorState, session_id::String)
    if state.client === nothing || !state.connected
        return false
    end
    
    send_request(state.client, CloseSessionRequest("close_session", session_id, now()))
    add_activity!(state, "Closing session...")
    return true
end

function save_sessions!(state::TypstEditorState)
    if state.client === nothing || !state.connected
        return false
    end
    
    send_request(state.client, SaveSessionsRequest("save_sessions", now()))
    add_activity!(state, "Saving sessions...")
    return true
end

# ═══════════════════════════════════════════════════════════════════════
# Message Actions
# ═══════════════════════════════════════════════════════════════════════

"""
    send_chat_message!(state::TypstEditorState, content::String; 
                       session_id::Union{String,Nothing}=nothing,
                       attachments::Vector{Dict}=Dict{String,Any}[])

Send a chat message to the current or specified session.
Supports both text attachments (embedded in content) and image attachments (sent as proper attachments for ImageData).
"""
function send_chat_message!(state::TypstEditorState, content::String; 
                            session_id::Union{String,Nothing}=nothing,
                            attachments::Vector{Dict}=Dict{String,Any}[])
    if state.client === nothing || !state.connected
        set_status!(state, "Not connected to server")
        return false
    end
    
    target_session = session_id !== nothing ? session_id : state.current_session_id
    if target_session === nothing
        set_status!(state, "No active session")
        return false
    end
    
    # Separate image attachments (sent to server) from text attachments (embedded in content)
    full_content = content
    image_attachments = Dict{String,String}[]
    text_attachment_refs = []
    
    all_attachments = !isempty(attachments) ? attachments : state.attachments
    
    if !isempty(all_attachments)
        for att in all_attachments
            name = get(att, "filename", get(att, "name", "unnamed"))
            att_type = get(att, "mime", get(att, "type", "application/octet-stream"))
            att_content = get(att, "content", "")
            att_path = get(att, "path", "")
            
            # Check if this is an image attachment
            is_image = startswith(att_type, "image/") || 
                       endswith(name, r"\.jpe?g$|\.png$|\.gif$|\.webp$|\.bmp$|\.tiff?$")
            
            if is_image && !isempty(att_path)
                # Send image as proper attachment for ImageData creation
                push!(image_attachments, Dict("path" => att_path, "mime" => att_type))
            elseif !isempty(att_content)
                # For text files, embed the content directly in the message
                if att_type == "text/plain" || att_type == "text/markdown" || 
                   endswith(name, r"\.txt$|\.md$|\.jl$|\.py$|\.js$|\.css$|\.html$")
                    push!(text_attachment_refs, "\n\n---\n**File: $(name)**\n\n```\n$(att_content)\n```")
                else
                    # For other binary files without path, just reference
                    push!(text_attachment_refs, "\n[Attached file: $(name)]")
                end
            else
                push!(text_attachment_refs, "\n[Attached: $(name)]")
            end
        end
        full_content = content * join(text_attachment_refs)
    end
    
    req = if !isempty(image_attachments)
        SendMessageRequest("send_message", full_content, target_session, now(), image_attachments)
    else
        SendMessageRequest("send_message", full_content, target_session, now())
    end
    
    send_request(state.client, req)
    
    # Clear input and attachments
    state.current_input = ""
    empty!(state.attachments)
    
    add_activity!(state, "Sending message...")
    
    return true
end

function request_messages!(state::TypstEditorState; session_id::Union{String,Nothing}=nothing)
    if state.client === nothing || !state.connected
        return false
    end
    
    target_session = session_id !== nothing ? session_id : state.current_session_id
    if target_session === nothing
        return false
    end
    
    send_request(state.client, GetMessagesRequest("get_messages", target_session, now()))
    return true
end

function delete_message!(state::TypstEditorState, message_index::Int)
    if state.client === nothing || !state.connected
        return false
    end
    
    if state.current_session_id === nothing
        return false
    end
    
    send_request(state.client, DeleteMessageRequest("delete_message", state.current_session_id, message_index, now()))
    add_activity!(state, "Deleting message...")
    return true
end

function edit_message!(state::TypstEditorState, message_index::Int, new_content::String)
    if state.client === nothing || !state.connected
        return false
    end
    
    if state.current_session_id === nothing
        return false
    end
    
    send_request(state.client, EditMessageRequest("edit_message", state.current_session_id, message_index, new_content, now()))
    add_activity!(state, "Editing message...")
    return true
end

function edit_and_regenerate!(state::TypstEditorState, message_index::Int, new_content::String)
    if state.client === nothing || !state.connected
        return false
    end
    
    if state.current_session_id === nothing
        return false
    end
    
    send_request(state.client, EditAndRegenerateRequest("edit_and_regenerate", state.current_session_id, message_index, new_content, now()))
    add_activity!(state, "Editing and regenerating...")
    return true
end

# ═══════════════════════════════════════════════════════════════════════
# Model Actions
# ═══════════════════════════════════════════════════════════════════════

function request_models!(state::TypstEditorState, provider::String="ollama")
    if state.client === nothing || !state.connected
        return false
    end
    
    send_request(state.client, ListModelsRequest("list_models", provider, now()))
    return true
end

function set_model!(state::TypstEditorState, model::String, provider::String="ollama")
    if state.client === nothing || !state.connected
        return false
    end
    
    if state.current_session_id === nothing
        return false
    end
    
    send_request(state.client, SetModelRequest("set_model", state.current_session_id, model, provider, now()))
    add_activity!(state, "Setting model to $model...")
    return true
end

# ═══════════════════════════════════════════════════════════════════════
# Tool Actions
# ═══════════════════════════════════════════════════════════════════════

function confirm_tool_call!(state::TypstEditorState, approved::Bool)
    if state.client === nothing || !state.connected
        return false
    end
    
    if !state.waiting_for_tool_permission || state.current_tool_call === nothing
        return false
    end
    
    tc = state.current_tool_call
    send_request(state.client, ExecuteToolRequest(
        "execute_tool",
        tc["session_id"],
        tc["tool_call_id"],
        approved,
        now()
    ))
    
    set_status!(state, approved ? "Tool approved, executing..." : "Tool denied")
    add_activity!(state, approved ? "Approved tool: $(tc["tool_name"])" : "Denied tool: $(tc["tool_name"])")
    
    return true
end

function interrupt_streaming!(state::TypstEditorState)
    if state.client === nothing || !state.connected
        return false
    end
    
    send_request(state.client, InterruptRequest("interrupt", now()))
    add_activity!(state, "Interrupting...")
    return true
end

# ═══════════════════════════════════════════════════════════════════════
# Workspace Actions
# ═══════════════════════════════════════════════════════════════════════

function refresh_workspace!(state::TypstEditorState; path::String="")
    target_path = isempty(path) ? state.workspace_path : path
    
    try
        if isdir(target_path)
            files = readdir(target_path)
            state.workspace_path = target_path
            state.workspace_files = filter(f -> !startswith(f, "."), files)
            set_status!(state, "Workspace refreshed: $(length(files)) files")
        end
        return true
    catch e
        @warn "Failed to refresh workspace" error=e path=target_path
        set_status!(state, "Failed to refresh workspace")
        return false
    end
end

function change_workspace!(state::TypstEditorState, new_path::String)
    if isdir(new_path)
        state.workspace_path = new_path
        refresh_workspace!(state)
        add_activity!(state, "Changed workspace to: $new_path")
        return true
    end
    return false
end

# ═══════════════════════════════════════════════════════════════════════
# Typst-specific Actions
# ═══════════════════════════════════════════════════════════════════════

"""
    compile_typst!(state::TypstEditorState; content=nothing)

Compile the current document to PDF.
"""
function compile_typst!(state::TypstEditorState; content::Union{String,Nothing}=nothing)
    typst_content = content !== nothing ? content : state.document.content
    
    if isempty(strip(typst_content))
        set_status!(state, "Cannot compile empty document")
        return false
    end
    
    state.pdf_preview.is_compiling = true
    set_status!(state, "Compiling Typst...")
    add_activity!(state, "Compiling document...")
    
    @async begin
        try
            result = compile_typst_to_pdf(typst_content)
            set_pdf_result!(state, result)
            
            if result.success
                set_status!(state, "PDF compiled successfully")
                document_saved!(state)
                add_activity!(state, "PDF compiled", Dict("filename" => state.document.filename))
            else
                set_status!(state, "Compilation failed: $(result.error)")
                add_activity!(state, "Compilation failed", Dict("error" => result.error))
            end
            
            # Update UI with results
            update_editor_ui(state)
            
        catch e
            @error "Compilation failed" error=e
            state.pdf_preview.is_compiling = false
            state.pdf_preview.last_compile_error = string(e)
            set_status!(state, "Compilation error: $e")
            add_activity!(state, "Compilation error", Dict("error" => string(e)))
        end
    end
    
    return true
end

"""
    save_document!(state::TypstEditorState, filepath::String="")

Save the current document to disk.
"""
function save_document!(state::TypstEditorState, filepath::String="")
    target_path = isempty(filepath) ? state.document.path : filepath
    
    if isempty(target_path)
        # Need to prompt for save location
        return false
    end
    
    try
        open(target_path, "w") do f
            write(f, state.document.content)
        end
        
        state.document.path = target_path
        state.document.filename = basename(target_path)
        document_saved!(state)
        
        set_status!(state, "Saved: $(basename(target_path))")
        add_activity!(state, "Document saved", Dict("path" => target_path))
        update_editor_ui(state)
        
        return true
    catch e
        @error "Failed to save document" error=e path=target_path
        set_status!(state, "Save failed: $e")
        return false
    end
end

"""
    load_document!(state::TypstEditorState, filepath::String)

Load a document from disk.
"""
function load_document!(state::TypstEditorState, filepath::String)
    if !isfile(filepath)
        set_status!(state, "File not found: $filepath")
        return false
    end
    
    try
        content = read(filepath, String)
        state.document.content = content
        state.document.path = filepath
        state.document.filename = basename(filepath)
        document_saved!(state)
        
        set_status!(state, "Loaded: $(basename(filepath))")
        add_activity!(state, "Document loaded", Dict("path" => filepath))
        update_editor_ui(state)
        
        return true
    catch e
        @error "Failed to load document" error=e path=filepath
        set_status!(state, "Load failed: $e")
        return false
    end
end

"""
    insert_text!(state::TypstEditorState, text::String, position=nothing)

Insert text at the current cursor position or specified position.
"""
function insert_text!(state::TypstEditorState, text::String, position::Union{Int,Nothing}=nothing)
    pos = position !== nothing ? position : state.document.cursor_position
    
    content = state.document.content
    before = pos > 1 ? content[1:prevind(content, pos)] : ""
    after = pos <= length(content) ? content[pos:end] : ""
    
    state.document.content = before * text * after
    state.document.cursor_position = pos + length(text)
    document_modified!(state)
    update_editor_ui(state)
    
    return true
end

"""
    create_new_project!(state::TypstEditorState, name::String, path::String)

Create a new research project with default Typst template.
"""
function create_new_project!(state::TypstEditorState, name::String, path::String)
    project_path = joinpath(path, name)
    
    if isdir(project_path)
        set_status!(state, "Project already exists: $name")
        return false
    end
    
    try
        mkpath(project_path)
        
        # Create default main.typ with template
        main_file = joinpath(project_path, "main.typ")
        write(main_file, get_default_typst_template())
        
        # Create project structure
        mkpath(joinpath(project_path, "sections"))
        mkpath(joinpath(project_path, "figures"))
        mkpath(joinpath(project_path, "references"))
        
        # Create project metadata
        project = ResearchProject(
            id = string(uuid4()),
            name = name,
            path = project_path,
            main_document = "main.typ",
            documents = ["main.typ"]
        )
        
        state.current_project = project
        load_document!(state, main_file)
        change_workspace!(state, project_path)
        
        set_status!(state, "Created project: $name")
        add_activity!(state, "Project created", Dict("name" => name, "path" => project_path))
        update_editor_ui(state)
        
        return true
    catch e
        @error "Failed to create project" error=e name=name path=path
        set_status!(state, "Failed to create project: $e")
        return false
    end
end

"""
    get_default_typst_template() -> String

Get the default Typst template for new documents.
"""
function get_default_typst_template()::String
    return raw"""
# Document Title

*Author Name*

## Abstract

This is your research document. Start typing here...

## Introduction

#lorem(100)

## Methodology

Describe your methods here.

## Results

Present your results here.

## Conclusion

Summarize your findings.

---

// Available Typst features:
// #lorem(n) - Generate placeholder text
// #cite("key") - Add citations
// #figure(image(...)) - Add figures
// #equation - Mathematical equations
// #table - Tables
"""
end

"""
    generate_diff(old_content::String, new_content::String, path::String)::String

Generate a unified diff string using system `diff -u` command.
"""
function generate_diff(old_content::String, new_content::String, path::String)::String
    old_file = tempname()
    new_file = tempname()
    
    try
        write(old_file, old_content)
        write(new_file, new_content)
        
        # Use IOCapture for clean diff capture
        result = IOCapture.capture(rethrow=Union{}) do
            run(`diff -u "$old_file" "$new_file"`)
        end
        
        if length(result.output) > 0
            output = result.output
            
            # Filter out WebUI C library logging
            lines = split(output, '\n')
            filtered = String[]
            for line in lines
                if !isempty(line) && startswith(line, "[")
                    s = strip(line[2:end])
                    if startswith(s, "User]") || startswith(s, "Core]") || 
                       startswith(s, "Info]") || startswith(s, "Loop]") || 
                       startswith(s, "ObjC]")
                        continue
                    end
                end
                push!(filtered, line)
            end
            output = join(filtered, '\n')
            
            # Fix paths in diff header
            output = replace(output, "--- " * old_file => "--- a/" * path)
            output = replace(output, "+++ " * new_file => "+++ b/" * path)
            return output
        end
    catch
        # Fallback
    finally
        rm(old_file, force=true)
        rm(new_file, force=true)
    end
    
    return ""
end

# ═══════════════════════════════════════════════════════════════════════
# File Browser Action (New - FlootyCore feature)
# ═══════════════════════════════════════════════════════════════════════

"""
    list_files!(state::TypstEditorState, path::String=".")

Request file listing from FlootyCore server.
This allows browsing the filesystem via the server.
"""
function list_files!(state::TypstEditorState, path::String=".")
    if state.client === nothing || !state.connected
        set_status!(state, "Not connected to server")
        return false
    end
    
    send_request(state.client, ListFilesRequest("list_files", path, now()))
    add_activity!(state, "Listing files: $path")
    return true
end

"""
    read_file_for_attachment(path::String) -> String

Read a file and return its content as JSON for attachment.
For text files, returns the content. For images, returns just metadata.
"""
function read_file_for_attachment(path::String)::String
    try
        if !isfile(path)
            return JSON3.write(Dict("success" => false, "error" => "File not found: $path"))
        end
        
        filename = basename(path)
        filesize = stat(path).size
        mime = "application/octet-stream"
        
        if endswith(filename, r"\.jpe?g$") mime = "image/jpeg"
        elseif endswith(filename, r"\.png$") mime = "image/png"
        elseif endswith(filename, r"\.gif$") mime = "image/gif"
        elseif endswith(filename, r"\.webp$") mime = "image/webp"
        elseif endswith(filename, r"\.txt$") mime = "text/plain"
        elseif endswith(filename, r"\.md$") mime = "text/markdown"
        elseif endswith(filename, r"\.jl$") mime = "text/julia"
        elseif endswith(filename, r"\.py$") mime = "text/x-python"
        elseif endswith(filename, r"\.js$") mime = "application/javascript"
        elseif endswith(filename, r"\.json$") mime = "application/json"
        elseif endswith(filename, r"\.html?$") mime = "text/html"
        elseif endswith(filename, r"\.css$") mime = "text/css"
        end
        
        # Check if image
        is_image = startswith(mime, "image/")
        
        if is_image
            # For images, don't read - just return path for ImageData creation
            return JSON3.write(Dict(
                "success" => true,
                "path" => path,
                "filename" => filename,
                "size" => filesize,
                "mime" => mime,
                "is_image" => true,
                "content" => ""
            ))
        else
            # For text files, read the content
            content = read(path, String)
            return JSON3.write(Dict(
                "success" => true,
                "path" => path,
                "filename" => filename,
                "size" => filesize,
                "mime" => mime,
                "is_image" => false,
                "content" => content
            ))
        end
    catch e
        return JSON3.write(Dict("success" => false, "error" => string(e)))
    end
end
