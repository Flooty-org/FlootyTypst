#!/usr/bin/env julia
# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
# FlootyTypst - Types and State Definitions
#
# Extended AppState with Typst-specific functionality for research editing.
# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ

using FlootyWebSockets: SessionInfo, MessageItem, ModelInfo
using JSON3
using WebUI

# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
# Modal States
# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
@enum ModalState MODAL_NONE MODAL_CONFIRM MODAL_SETTINGS MODAL_MODEL_SELECT MODAL_TOOL_APPROVAL MODAL_PROJECT_BROWSER MODAL_FILE_BROWSER

# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
# Document Types
# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ

"""
    DocumentState

State of the currently open document in the editor.
"""
@kwdef mutable struct DocumentState
    content::String = ""
    filename::String = "main.typ"
    path::String = ""
    modified::Bool = false
    last_saved::Union{DateTime,Nothing} = nothing
    cursor_position::Int = 0
    selection_start::Int = 0
    selection_end::Int = 0
end

"""
    PDFPreviewState

State of the PDF preview panel.
"""
@kwdef mutable struct PDFPreviewState
    pdf_base64::Union{String,Nothing} = nothing
    pdf_path::Union{String,Nothing} = nothing
    is_compiling::Bool = false
    last_compile_error::Union{String,Nothing} = nothing
    last_compile_time::Union{DateTime,Nothing} = nothing
    zoom::Float64 = 1.0
    page::Int = 1
    total_pages::Int = 1
end

"""
    ResearchProject

A research project containing multiple documents and metadata.
"""
@kwdef mutable struct ResearchProject
    id::String = string(uuid4())
    name::String = "New Project"
    path::String = ""
    created_at::DateTime = now()
    updated_at::DateTime = now()
    main_document::String = "main.typ"
    documents::Vector{String} = String[]
    metadata::Dict{String,Any} = Dict{String,Any}()
end

"""
    Citation

An academic citation entry.
"""
@kwdef struct Citation
    id::String
    authors::Vector{String}
    title::String
    year::Int
    source::String
    tags::Vector{String}
    notes::String
end

# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
# Editor-specific Activity Types
# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ

"""
    EditorActivity

Types of activities that can appear in the activity log.
"""
const EDITOR_ACTIVITIES = Dict(
    "document_saved" => "ð¾ Document saved",
    "document_loaded" => "ð Document loaded",
    "pdf_compiled" => "ð PDF compiled",
    "pdf_error" => "â Compilation failed",
    "project_created" => "ð Project created",
    "project_opened" => "ð Project opened",
    "citation_added" => "ð Citation added",
    "chat_message" => "ð¬ Chat message"
)

# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
# Application State (Extended from FlootyApp pattern)
# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ

"""
    TypstEditorState

The complete state of the FlootyTypst application. Tracks connection,
sessions, documents, PDF preview, and research project state.
"""
@kwdef mutable struct TypstEditorState
    # âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
    # Base AppState fields (mirroring FlootyApp.AppState)
    # âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
    connected::Bool = false
    connection_status::String = "Disconnected"
    client::Union{WebSocketClient,Nothing} = nothing
    host::String = "localhost"
    port::Int = 8081
    window::UInt64 = 0

    # Server-provided data
    sessions::Vector{SessionInfo} = SessionInfo[]
    current_session_id::Union{String,Nothing} = nothing
    messages::Vector{MessageItem} = MessageItem[]

    # Available models
    available_models::Vector{ModelInfo} = ModelInfo[]
    current_provider::String = "ollama"
    current_model::String = ""

    # Streaming state
    is_streaming::Bool = false
    streaming_content::String = ""
    streaming_session_id::Union{String,Nothing} = nothing

    # Input state
    current_input::String = ""
    attachments::Vector{Dict{String,Any}} = Dict{String,Any}[]

    # Tool call state
    waiting_for_tool_permission::Bool = false
    current_tool_call::Union{Nothing,Dict{String,Any}} = nothing
    pending_tool_calls::Vector{Dict{String,Any}} = Dict{String,Any}[]

    # Modal state
    modal::ModalState = MODAL_NONE
    modal_data::Dict{String,Any} = Dict{String,Any}()

    # âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
    # Typst-specific state
    # âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ

    # Document editing
    document::DocumentState = DocumentState()
    pdf_preview::PDFPreviewState = PDFPreviewState()

    # Project management
    current_project::Union{ResearchProject,Nothing} = nothing
    recent_projects::Vector{String} = String[]

    # Citations and references
    citations::Vector{Citation} = Citation[]
    selected_citation::Union{Nothing,Citation} = nothing

    # Editor UI state
    editor_visible::Bool = true
    preview_visible::Bool = true
    chat_visible::Bool = true
    sidebar_visible::Bool = true

    # Split pane sizes (percentages)
    editor_width::Int = 50
    preview_width::Int = 50

    # Auto-compile settings
    auto_compile::Bool = true
    auto_save::Bool = true
    auto_save_interval::Int = 30  # seconds
    last_auto_save::DateTime = DateTime(0)

    # Slash commands and shortcuts
    slash_command_active::Bool = false
    slash_command_query::String = ""
    slash_command_suggestions::Vector{Dict{String,String}} = Dict{String,String}[]

    # âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
    # UI state (inherited from FlootyApp pattern)
    # âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
    sidebar_open::Bool = true
    settings_open::Bool = false
    selected_session_idx::Int = 0
    right_panel_tab::String = "chat"  # chat, activity, or preview

    # Viewport tracking
    scroll_position::Int = 0

    # Status message
    status_message::String = ""
    status_timestamp::DateTime = DateTime(0)

    # Workspace
    workspace_path::String = pwd()
    workspace_files::Vector{String} = String[]

    # Theme settings
    theme_settings::Dict{String,Any} = Dict{String,Any}(
        "opacity" => 0.65,
        "blur" => 20,
        "saturation" => 130,
        "border" => 0.1,
        "shadow" => 0.3,
        "radius" => 12,
        "grain" => 0.03,
        "background" => "gradient"
    )

    # Activity log
    activities::Vector{Dict{String,Any}} = Dict{String,Any}[]

    # File browser (FlootyCore feature)
    last_file_list::Vector{FileInfo} = FileInfo[]
    last_file_path::String = ""
end

# Global state instance (managed within module)
const EDITOR_STATE = Ref{Union{TypstEditorState,Nothing}}(nothing)

"""
    get_editor_state() -> TypstEditorState

Get the global application state.
"""
function get_editor_state()::TypstEditorState
    if EDITOR_STATE[] === nothing
        EDITOR_STATE[] = TypstEditorState()
    end
    return EDITOR_STATE[]
end

"""
    reset_editor_state!()

Reset the application state to defaults.
"""
function reset_editor_state!()
    EDITOR_STATE[] = TypstEditorState()
end

"""
    set_connected!(state::TypstEditorState, connected::Bool)

Update connection status.
"""
function set_connected!(state::TypstEditorState, connected::Bool)
    state.connected = connected
    state.connection_status = connected ? "Connected" : "Disconnected"
end

"""
    set_status!(state::TypstEditorState, message::String)

Set a status message with current timestamp.
"""
function set_status!(state::TypstEditorState, message::String)
    state.status_message = message
    state.status_timestamp = now()
end

"""
    current_session(state::TypstEditorState) -> Union{SessionInfo,Nothing}

Get the currently active chat session.
"""
function current_session(state::TypstEditorState)::Union{SessionInfo,Nothing}
    if state.current_session_id === nothing
        return nothing
    end
    for s in state.sessions
        if s.id == state.current_session_id
            return s
        end
    end
    return nothing
end

"""
    session_by_id(state::TypstEditorState, session_id::String) -> Union{SessionInfo,Nothing}

Find a session by its ID.
"""
function session_by_id(state::TypstEditorState, session_id::String)::Union{SessionInfo,Nothing}
    for s in state.sessions
        if s.id == session_id
            return s
        end
    end
    return nothing
end

# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
# Document Operations
# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ

"""
    document_modified!(state::TypstEditorState)

Mark the current document as modified.
"""
function document_modified!(state::TypstEditorState)
    state.document.modified = true
end

"""
    document_saved!(state::TypstEditorState)

Mark the current document as saved.
"""
function document_saved!(state::TypstEditorState)
    state.document.modified = false
    state.document.last_saved = now()
    state.pdf_preview.last_compile_time = now()
end

"""
    set_document_content!(state::TypstEditorState, content::String)

Update the document content and mark as modified.
"""
function set_document_content!(state::TypstEditorState, content::String)
    state.document.content = content
    document_modified!(state)
end

"""
    get_selection_text(state::TypstEditorState) -> String

Get the currently selected text from the editor.
"""
function get_selection_text(state::TypstEditorState)::String
    start_pos = min(state.document.selection_start, state.document.selection_end)
    end_pos = max(state.document.selection_start, state.document.selection_end)
    if start_pos < 1 || end_pos > length(state.document.content)
        return ""
    end
    return state.document.content[start_pos:end_pos]
end

"""
    has_selection(state::TypstEditorState) -> Bool

Check if there is an active text selection.
"""
function has_selection(state::TypstEditorState)::Bool
    return state.document.selection_start != state.document.selection_end
end

# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
# PDF Preview Operations
# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ

"""
    set_pdf_result!(state::TypstEditorState, result::TypstCompilationResult)

Update PDF preview state from a compilation result.
"""
function set_pdf_result!(state::TypstEditorState, result)
    state.pdf_preview.is_compiling = false

    if result.success
        state.pdf_preview.pdf_base64 = result.pdf_base64
        state.pdf_preview.pdf_path = result.pdf_path
        state.pdf_preview.last_compile_error = nothing
        state.pdf_preview.last_compile_time = now()
    else
        state.pdf_preview.last_compile_error = result.error
    end
end

# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
# Activity Log
# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ

"""
    add_activity!(state::TypstEditorState, message::String; details::Dict=Dict())

Add an entry to the activity log.
"""
function add_activity!(state::TypstEditorState, message::String; details::Dict{String,Any}=Dict{String,Any}())
    activity = Dict{String,Any}(
        "message" => message,
        "timestamp" => string(now()),
        "details" => details
    )
    pushfirst!(state.activities, activity)

    # Keep only last 100 activities
    if length(state.activities) > 100
        resize!(state.activities, 100)
    end
end

# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
# Slash Commands
# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ

"""
    SLASH_COMMANDS

Available slash commands for research assistance.
"""
const SLASH_COMMANDS = [
    Dict("command" => "/expand", "description" => "Expand selected text with more detail", "icon" => "ð"),
    Dict("command" => "/simplify", "description" => "Simplify the language", "icon" => "âï¸"),
    Dict("command" => "/academic", "description" => "Make writing more formal/academic", "icon" => "ð"),
    Dict("command" => "/cite", "description" => "Suggest relevant citations", "icon" => "ð"),
    Dict("command" => "/proofread", "description" => "Check grammar and style", "icon" => "â"),
    Dict("command" => "/figure", "description" => "Generate figure caption", "icon" => "ð"),
    Dict("command" => "/compile", "description" => "Compile document to PDF", "icon" => "ð"),
    Dict("command" => "/save", "description" => "Save current document", "icon" => "ð¾"),
    Dict("command" => "/template", "description" => "Insert document template", "icon" => "ð"),
]

"""
    process_slash_command(state::TypstEditorState, command::String, args::String) -> String

Process a slash command and return the transformed prompt.
"""
function process_slash_command(state::TypstEditorState, command::String, args::String)::String
    text_to_process = isempty(args) && has_selection(state) ? get_selection_text(state) : args

    if isempty(text_to_process) && command != "/compile" && command != "/save"
        return "Please select text or provide content to process with $command"
    end

    # Map command to prompt transformation
    command_prompts = Dict(
        "/expand" => """Expand the following text with more detail and depth. Maintain academic tone and add supporting context.

Text: $text_to_process

Provide an expanded version:""",

        "/simplify" => """Simplify the following text while preserving meaning. Use clearer language and shorter sentences.

Text: $text_to_process

Provide a simplified version:""",

        "/academic" => """Rewrite the following in a formal academic style. Use passive voice where appropriate and precise terminology.

Text: $text_to_process

Provide an academic rewrite:""",

        "/cite" => """Suggest relevant academic citations for the following claim. Format: Author Year, brief description.

Claim: $text_to_process

Suggested citations:""",

        "/proofread" => """Proofread and improve the following text. Fix grammar, style, and clarity issues.

Text: $text_to_process

Proofread version:""",

        "/figure" => """Generate a descriptive caption for a figure showing: $text_to_process

Caption:""",

        "/compile" => "[SYSTEM: Compile the current document to PDF]",
        "/save" => "[SYSTEM: Save the current document]",

        "/template" => """Insert a document template for $text_to_process.

Available templates: article, report, letter, thesis"""
    )

    return get(command_prompts, command, "Process: $text_to_process")
end

# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ
# UI Update Function
# âââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââââ

"""
    update_editor_ui(state::TypstEditorState)

Send the full editor state to the JavaScript frontend.
"""
function update_editor_ui(state::TypstEditorState)
    if state.window == 0
        return
    end

    # Prepare session info
    current_session_info = nothing
    if state.current_session_id !== nothing
        for s in state.sessions
            if s.id == state.current_session_id
                current_session_info = Dict(
                    "id" => s.id,
                    "name" => s.name,
                    "provider" => s.provider,
                    "model" => s.model,
                    "messageCount" => s.message_count
                )
                break
            end
        end
    end

    # Prepare project info
    project_info = nothing
    if state.current_project !== nothing
        project_info = Dict(
            "id" => state.current_project.id,
            "name" => state.current_project.name,
            "mainDocument" => state.current_project.main_document,
            "documents" => state.current_project.documents
        )
    end

    # Prepare PDF info (including base64 data for display)
    pdf_info = Dict(
        "hasPDF" => state.pdf_preview.pdf_base64 !== nothing,
        "isCompiling" => state.pdf_preview.is_compiling,
        "error" => state.pdf_preview.last_compile_error,
        "zoom" => state.pdf_preview.zoom,
        "page" => state.pdf_preview.page,
        "totalPages" => state.pdf_preview.total_pages,
        "base64" => state.pdf_preview.pdf_base64 === nothing ? "" : state.pdf_preview.pdf_base64
    )

    # Prepare document info
    document_info = Dict(
        "content" => state.document.content,
        "filename" => state.document.filename,
        "path" => state.document.path,
        "modified" => state.document.modified,
        "cursorPosition" => state.document.cursor_position,
        "hasSelection" => has_selection(state)
    )

    # Build full state
    data = Dict(
        # Base app state
        "connected" => state.connected,
        "connectionStatus" => state.connection_status,
        "sessions" => [Dict("id" => s.id, "name" => s.name, "provider" => s.provider, "model" => s.model, "messageCount" => s.message_count) for s in state.sessions],
        "currentSession" => state.current_session_id === nothing ? "" : state.current_session_id,
        "currentSessionInfo" => current_session_info,
        "messages" => [Dict("role" => string(role(m.message)), "content" => content(m.message) === nothing ? "" : content(m.message), "timestamp" => m.timestamp) for m in state.messages],
        "isStreaming" => state.is_streaming,
        "streamingContent" => state.streaming_content,
        "waitingForTool" => state.waiting_for_tool_permission,
        "currentTool" => state.current_tool_call,
        "availableModels" => [Dict("name" => m.name, "provider" => m.provider) for m in state.available_models],
        "currentModel" => state.current_model,
        "currentProvider" => state.current_provider,

        # Editor-specific state
        "document" => document_info,
        "pdfPreview" => pdf_info,
        "project" => project_info,
        "autoCompile" => state.auto_compile,
        "autoSave" => state.auto_save,
        "editorVisible" => state.editor_visible,
        "previewVisible" => state.preview_visible,
        "chatVisible" => state.chat_visible,
        "sidebarVisible" => state.sidebar_visible,
        "rightPanelTab" => state.right_panel_tab,
        "slashCommandActive" => state.slash_command_active,
        "slashCommandSuggestions" => state.slash_command_suggestions,
        "slashCommandQuery" => state.slash_command_query,

        # Workspace and settings
        "workspacePath" => state.workspace_path,
        "workspaceFiles" => state.workspace_files,
        "themeSettings" => state.theme_settings,
        "activities" => state.activities,
        "statusMessage" => state.status_message
    )

    json = JSON3.write(data)

    # Send to JavaScript
    try
        script = """
            if (typeof window.updateTypstState === 'function') {
                window.updateTypstState($json);
            } else if (typeof window.updateState === 'function') {
                window.updateState($json);
            } else {
                console.log('[Julia] updateTypstState not ready yet');
            }
        """
        result = WebUI.webui_script(state.window, script, 0, 65536)
    catch e
        @debug "Failed to update UI: $e"
    end
end
