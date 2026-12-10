#!/usr/bin/env julia
# ═══════════════════════════════════════════════════════════════════════
# FlootyTypst - Protocol Message Handlers
#
# Handles incoming messages from FlootyCore via WebSocket.
# Dispatch-based handlers for each server message type.
# ═══════════════════════════════════════════════════════════════════════

using FlootyAbstract
using FlootyWebSockets
using Dates
using JSON3

export handle_server_message, TypstProtocolHandler

# ═══════════════════════════════════════════════════════════════════════
# Dispatch-based Message Handlers
# ═══════════════════════════════════════════════════════════════════════

"""
    handle_server_message(state::TypstEditorState, msg::AbstractServerMessage)

Dispatch handler for incoming server messages.
Routes each message to the appropriate handler based on type.
"""
function handle_server_message(state::TypstEditorState, msg::FlootyAbstract.AbstractServerMessage)
    _debug_log("handle_server_message dispatch: $(typeof(msg))")
    _handle_dispatch(state, msg)
end

# Generic fallback handler
function _handle_dispatch(state::TypstEditorState, msg::T) where T
    _debug_log("_handle_dispatch: no handler for $(typeof(msg))")
    @warn "No handler for message type: $(typeof(msg))"
    set_status!(state, "Unknown message type received")
end

# ═══════════════════════════════════════════════════════════════════════
# Connection & Session Handlers
# ═══════════════════════════════════════════════════════════════════════

function _handle_dispatch(state::TypstEditorState, msg::WelcomeResponse)
    _debug_log("WelcomeResponse: connection_id=$(msg.connection_id)")
    
    try
        set_connected!(state, true)
        add_activity!(state, "Connected to FlootyCore v$(msg.server_version)")
        _debug_log("WelcomeResponse: state.connected set to true")
        
        if state.client !== nothing
            _debug_log("WelcomeResponse: requesting sessions list")
            send_request(state.client, ListSessionsRequest("list_sessions", now()))
            
            # Also request available models asynchronously
            _debug_log("WelcomeResponse: requesting models list")
            send_request(state.client, ListModelsRequest("list_models", state.current_provider, now()))
        else
            _debug_log("WelcomeResponse: ERROR - state.client is nothing!")
        end
    catch e
        _debug_log("ERROR in WelcomeResponse handler: $e")
        @error "WelcomeResponse handler failed" error=e
    end
end

function _handle_dispatch(state::TypstEditorState, msg::SessionCreatedResponse)
    @info "Session created" session_id=msg.session_id name=msg.name
    push!(state.sessions, SessionInfo(msg.session_id, msg.name, msg.provider, msg.model, msg.created_at, 0))
    state.current_session_id = msg.session_id
    empty!(state.messages)
    state.scroll_position = 0
    set_status!(state, "Created session")
end

function _handle_dispatch(state::TypstEditorState, msg::SessionsListResponse)
    @info "[Protocol] SessionsListResponse: $(length(msg.sessions)) sessions"
    state.sessions = msg.sessions
    
    if isdefined(msg, :active_session_id) && msg.active_session_id !== nothing && !isempty(msg.active_session_id)
        state.current_session_id = msg.active_session_id
    end
    
    # Request messages for current session
    if state.current_session_id !== nothing && state.client !== nothing
        @info "[Protocol] Requesting messages for session $(state.current_session_id)"
        send_request(state.client, GetMessagesRequest("get_messages", state.current_session_id, now()))
    end
end

function _handle_dispatch(state::TypstEditorState, msg::SessionSwitchedResponse)
    @info "Switched session" session_id=msg.session_id
    state.current_session_id = msg.session_id
    empty!(state.messages)
    state.scroll_position = 0
    set_status!(state, "Switched session")
    
    if state.client !== nothing
        send_request(state.client, GetMessagesRequest("get_messages", msg.session_id, now()))
    end
end

function _handle_dispatch(state::TypstEditorState, msg::SessionClosedResponse)
    @info "Session closed" session_id=msg.session_id
    
    closed_idx = findfirst(s -> s.id == msg.session_id, state.sessions)
    filter!(s -> s.id != msg.session_id, state.sessions)
    
    if state.current_session_id == msg.session_id
        empty!(state.messages)
        state.scroll_position = 0
        
        if isempty(state.sessions)
            state.current_session_id = nothing
        elseif closed_idx !== nothing && closed_idx <= length(state.sessions)
            state.current_session_id = state.sessions[closed_idx].id
        else
            state.current_session_id = state.sessions[end].id
        end
        
        if state.current_session_id !== nothing && state.client !== nothing
            send_request(state.client, GetMessagesRequest("get_messages", state.current_session_id, now()))
        end
    end
    set_status!(state, "Session closed")
end

# ═══════════════════════════════════════════════════════════════════════
# Message Handlers
# ═══════════════════════════════════════════════════════════════════════

function _handle_dispatch(state::TypstEditorState, msg::MessageAckResponse)
    @debug "Message acknowledged" session_id=msg.session_id
    if state.client !== nothing && state.current_session_id !== nothing
        send_request(state.client, GetMessagesRequest("get_messages", state.current_session_id, now()))
    end
end

function _handle_dispatch(state::TypstEditorState, msg::MessagesListResponse)
    @debug "Received messages" count=length(msg.messages) session_id=msg.session_id
    state.messages = msg.messages
    
    if msg.session_id !== nothing
        for (i, s) in enumerate(state.sessions)
            if s.id == msg.session_id
                state.sessions[i] = SessionInfo(
                    s.id, s.name, s.provider, s.model, s.created_at, length(msg.messages)
                )
                break
            end
        end
    end
end

# ═══════════════════════════════════════════════════════════════════════
# Streaming Handlers
# ═══════════════════════════════════════════════════════════════════════

function _handle_dispatch(state::TypstEditorState, msg::StreamChunkEvent)
    state.is_streaming = true
    state.streaming_content *= msg.content
    state.streaming_session_id = msg.session_id
end

function _handle_dispatch(state::TypstEditorState, msg::StreamCompleteEvent)
    @info "Stream complete" session_id=msg.session_id
    state.is_streaming = false
    state.streaming_content = ""
    state.streaming_session_id = nothing
    
    if state.client !== nothing && state.current_session_id !== nothing
        send_request(state.client, GetMessagesRequest("get_messages", state.current_session_id, now()))
    end
end

function _handle_dispatch(state::TypstEditorState, msg::InterruptedResponse)
    @info "Streaming interrupted"
    state.is_streaming = false
    state.streaming_content = ""
    set_status!(state, "Streaming interrupted")
end

# ═══════════════════════════════════════════════════════════════════════
# Tool Call Handlers
# ═══════════════════════════════════════════════════════════════════════

function _handle_dispatch(state::TypstEditorState, msg::ToolCallEvent)
    @info "Tool call pending" tool_name=msg.tool_name session_id=msg.session_id
    
    tool_call = Dict(
        "tool_call_id" => msg.tool_call_id,
        "tool_name" => msg.tool_name,
        "arguments" => msg.arguments,
        "session_id" => msg.session_id
    )
    
    push!(state.pending_tool_calls, tool_call)
    
    if !state.waiting_for_tool_permission
        state.waiting_for_tool_permission = true
        state.current_tool_call = tool_call
        set_status!(state, "Tool '$(msg.tool_name)' requires approval")
    end
    
    if state.client !== nothing && state.current_session_id !== nothing
        send_request(state.client, GetMessagesRequest("get_messages", state.current_session_id, now()))
    end
end

function _handle_dispatch(state::TypstEditorState, msg::ToolExecutedResponse)
    @info "Tool executed" success=msg.success
    
    if !isempty(state.pending_tool_calls)
        popfirst!(state.pending_tool_calls)
    end
    
    if !isempty(state.pending_tool_calls)
        state.current_tool_call = state.pending_tool_calls[1]
        tool_name = state.current_tool_call["tool_name"]
        set_status!(state, "Next tool: $tool_name requires approval")
    else
        state.waiting_for_tool_permission = false
        state.current_tool_call = nothing
        set_status!(state, "All tools processed")
    end
    
    if state.client !== nothing && state.current_session_id !== nothing
        send_request(state.client, GetMessagesRequest("get_messages", state.current_session_id, now()))
    end
end

# ═══════════════════════════════════════════════════════════════════════
# Model & Settings Handlers
# ═══════════════════════════════════════════════════════════════════════

function _handle_dispatch(state::TypstEditorState, msg::ListModelsResponse)
    @info "Received models list" provider=msg.provider count=length(msg.models)
    state.available_models = msg.models
    state.current_provider = msg.provider
end

function _handle_dispatch(state::TypstEditorState, msg::SetModelResponse)
    @info "Model set" session_id=msg.session_id model=msg.model
    set_status!(state, "Model set to: $(msg.model)")
end

function _handle_dispatch(state::TypstEditorState, msg::SaveSessionsResponse)
    @info "Sessions saved" count=msg.saved_count
    set_status!(state, "Sessions saved")
end

function _handle_dispatch(state::TypstEditorState, msg::ListFilesResponse)
    @info "Received file list" path=msg.path count=length(msg.files) error=msg.error
    # Store file list in state for UI rendering
    state.last_file_list = msg.files
    state.last_file_path = msg.path
    if !isempty(msg.error)
        set_status!(state, "File browser error: $(msg.error)")
    else
        set_status!(state, "Listed $(length(msg.files)) items in $(msg.path)")
        # Open file browser modal
        state.modal = MODAL_FILE_BROWSER
        state.modal_data["files"] = msg.files
        state.modal_data["current_path"] = msg.path
    end
end

# ═══════════════════════════════════════════════════════════════════════
# Message Operations Handlers
# ═══════════════════════════════════════════════════════════════════════

function _handle_dispatch(state::TypstEditorState, msg::MessageDeletedResponse)
    @info "Message deleted" session_id=msg.session_id index=msg.message_index
    if state.client !== nothing && state.current_session_id !== nothing
        send_request(state.client, GetMessagesRequest("get_messages", state.current_session_id, now()))
    end
end

function _handle_dispatch(state::TypstEditorState, msg::MessageEditedResponse)
    @info "Message edited" session_id=msg.session_id index=msg.message_index
    if state.client !== nothing && state.current_session_id !== nothing
        send_request(state.client, GetMessagesRequest("get_messages", state.current_session_id, now()))
    end
end

function _handle_dispatch(state::TypstEditorState, msg::NameGeneratedResponse)
    @info "Session name generated" session_id=msg.session_id name=msg.generated_name
    for (i, s) in enumerate(state.sessions)
        if s.id == msg.session_id
            state.sessions[i] = SessionInfo(s.id, msg.generated_name, s.provider, s.model, s.created_at, s.message_count)
            break
        end
    end
end

function _handle_dispatch(state::TypstEditorState, msg::EditAndRegenerateResponse)
    @info "Edit and regenerate complete" session_id=msg.session_id index=msg.message_index
    if state.client !== nothing && state.current_session_id !== nothing
        send_request(state.client, GetMessagesRequest("get_messages", state.current_session_id, now()))
    end
end

# ═══════════════════════════════════════════════════════════════════════
# System Handlers
# ═══════════════════════════════════════════════════════════════════════

function _handle_dispatch(state::TypstEditorState, msg::PongResponse)
    @debug "Pong received"
end

function _handle_dispatch(state::TypstEditorState, msg::ErrorResponse)
    @error "Server error" code=msg.error_code message=msg.message
    set_status!(state, "Error: $(msg.message)")
end

# ═══════════════════════════════════════════════════════════════════════
# Protocol Handler Struct
# ═══════════════════════════════════════════════════════════════════════

"""
    TypstProtocolHandler

Protocol handler that implements AbstractClientProtocol.
Routes messages to the global application state.
"""
mutable struct TypstProtocolHandler <: FlootyAbstract.AbstractClientProtocol
    state::Union{TypstEditorState,Nothing}
    
    TypstProtocolHandler() = new(nothing)
end

function FlootyAbstract.handle_server_message(handler::TypstProtocolHandler, msg::FlootyAbstract.AbstractServerMessage)
    try
        current_state = get_editor_state()
        @info "[Handler] Received: $(typeof(msg))"
        handle_server_message(current_state, msg)
        @info "[Handler] Done, connected=$(current_state.connected), window=$(current_state.window)"
        if current_state.window != 0
            update_editor_ui(current_state)
        else
            @info "[Handler] Skipping UI update - window is 0"
        end
    catch e
        @error "[Handler] ERROR processing message" error=e typeof_msg=typeof(msg)
        showerror(stdout, e)
        Base.show_backtrace(stdout, catch_backtrace())
    end
end
