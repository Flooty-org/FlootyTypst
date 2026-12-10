module FlootyTypst

using Dates
using UUIDs
using JSON3
using FlootyAbstract
using FlootyEditor
using FlootyPDF

export TypstComment, TypstProject
export open_typst_project, typst_projects, typst_project, close_typst_project!
export typst_path, typst_root, typst_status
export set_source!, save_source!, compile_project!
export add_comment!, list_comments, resolve_comment!, delete_comment!
export export_pdf!

include("typst_compiler.jl")
using .TypstCompiler

struct TypstComment
    id::String
    page::Int
    x::Float64
    y::Float64
    width::Float64
    height::Float64
    text::String
    author::String
    resolved::Bool
    created_at::DateTime
end

mutable struct TypstProject
    id::String
    parent::Union{Nothing,String}
    path::String
    project_root::String
    editor_id::String
    pdf_id::String
    status::String
    diagnostics::Vector{TypstDiagnostic}
    created_at::DateTime
end

const TYPST_PROJECTS = Dict{String,TypstProject}()
const TYPST_COMMENTS = Dict{String,Vector{TypstComment}}()
const TYPST_LOCK = ReentrantLock()

function _resolve_input(path::AbstractString)
    raw = strip(String(path))
    isempty(raw) && throw(ArgumentError("Typst path cannot be empty"))
    if isdir(raw)
        candidate = joinpath(raw, "main.typ")
        if !isfile(candidate)
            write(candidate, "#set text(font: \"New Computer Modern\")\n\n= Main\n")
        end
        return (candidate, raw)
    elseif isfile(raw)
        endswith(lowercase(raw), ".typ") || throw(ArgumentError("expected a .typ file: $raw"))
        return (normpath(raw), dirname(normpath(raw)))
    end
    throw(ArgumentError("Typst path does not exist: $raw"))
end

function open_typst_project(path::AbstractString; id::AbstractString = "typst-" * string(uuid4()),
                            parent::Union{Nothing,AbstractString} = nothing)
    input, root = _resolve_input(path)
    projectId = String(id)
    editor = FlootyEditor.open_editor(input; id = projectId * "-editor", parent = parent, project_root = root)
    pdf = FlootyPDF.open_pdf(""; id = projectId * "-pdf", parent = parent === nothing ? editor.id : String(parent))
    push!(editor.children, pdf.id)
    project = TypstProject(projectId, parent === nothing ? nothing : String(parent), input, root, editor.id, pdf.id, "ready", TypstDiagnostic[], now(UTC))
    lock(TYPST_LOCK) do
        TYPST_PROJECTS[projectId] = project
        TYPST_COMMENTS[pdf.id] = TypstComment[]
    end
    project
end

typst_projects() = lock(TYPST_LOCK) do
    collect(values(TYPST_PROJECTS))
end

function typst_project(id::AbstractString)
    project = lock(TYPST_LOCK) do
        get(TYPST_PROJECTS, String(id), nothing)
    end
    project === nothing && throw(ArgumentError("Typst project not found: $id"))
    project
end

function typst_editor(project::TypstProject)
    FlootyEditor.editor_session(project.editor_id)
end

function typst_pdf(project::TypstProject)
    FlootyPDF.pdf_session(project.pdf_id)
end

typst_path(project::TypstProject) = project.path
typst_root(project::TypstProject) = project.project_root
typst_status(project::TypstProject) = project.status

function typst_state(project::TypstProject)
    Dict{String,Any}(
        "id" => project.id,
        "path" => project.path,
        "project_root" => project.project_root,
        "status" => project.status,
        "editor" => project.editor_id,
        "pdf" => project.pdf_id,
        "diagnostics" => Any[Dict("severity" => String(item.severity), "message" => item.message, "file" => item.file, "line" => item.line, "column" => item.column) for item in project.diagnostics],
        "comments" => length(get(TYPST_COMMENTS, project.pdf_id, TypstComment[]))
    )
end

function set_source!(project::TypstProject, source::AbstractString; compile::Bool = true)
    editor = typst_editor(project)
    FlootyEditor.set_content!(editor, source; source = "user")
    write(project.path, source)
    compile ? compile_project!(project) : project
end

function save_source!(project::TypstProject)
    editor = typst_editor(project)
    write(project.path, FlootyEditor.get_content(editor))
    FlootyEditor.mark_saved!(editor; path = project.path)
    project
end

function compile_project!(project::TypstProject)
    save_source!(project)
    result = compile_typst_file(project.path)
    project.diagnostics = result.diagnostics
    if result.success
        pdf = typst_pdf(project)
        FlootyPDF.set_bytes!(pdf, something(result.bytes, UInt8[]); name = splitext(basename(project.path))[1] * ".pdf")
        project.status = "ready"
    else
        project.status = "error"
    end
    project
end

function export_pdf!(project::TypstProject, output::AbstractString)
    compile_project!(project)
    pdf = typst_pdf(project)
    state = FlootyPDF.pdf_state(pdf)
    bytes = get(state, "bytes", UInt8[])
    isempty(bytes) && throw(ArgumentError("no compiled PDF is available"))
    mkpath(dirname(output))
    write(output, bytes)
    output
end

function _comments_file(project::TypstProject)
    joinpath(project.project_root, ".flooty", "comments.json")
end

function _save_comments(project::TypstProject)
    destination = _comments_file(project)
    mkpath(dirname(destination))
    items = get(TYPST_COMMENTS, project.pdf_id, TypstComment[])
    serialized = Any[Dict(
        "id" => item.id,
        "page" => item.page,
        "x" => item.x,
        "y" => item.y,
        "width" => item.width,
        "height" => item.height,
        "text" => item.text,
        "author" => item.author,
        "resolved" => item.resolved,
        "created_at" => Dates.format(item.created_at, dateformat"yyyy-mm-ddTHH:MM:SSZ")
    ) for item in items]
    open(destination, "w") do io
        JSON3.write(io, serialized)
    end
    destination
end

function add_comment!(project::TypstProject, page::Integer, x::Real, y::Real, width::Real, height::Real, text::AbstractString; author::AbstractString = "user")
    page >= 1 || throw(ArgumentError("comment page must be at least 1"))
    0 <= x <= 1 && 0 <= y <= 1 && 0 < width <= 1 && 0 < height <= 1 || throw(ArgumentError("comment geometry must be normalized between 0 and 1"))
    comment = TypstComment(string(uuid4()), Int(page), Float64(x), Float64(y), Float64(width), Float64(height), String(text), String(author), false, now(UTC))
    lock(TYPST_LOCK) do
        push!(get!(TYPST_COMMENTS, project.pdf_id, TypstComment[]), comment)
    end
    _save_comments(project)
    comment
end

function list_comments(project::TypstProject; include_resolved::Bool = true)
    items = copy(get(TYPST_COMMENTS, project.pdf_id, TypstComment[]))
    return include_resolved ? items : filter(item -> !item.resolved, items)
end

function resolve_comment!(project::TypstProject, id::AbstractString; resolved::Bool = true)
    lock(TYPST_LOCK) do
        comments = get!(TYPST_COMMENTS, project.pdf_id, TypstComment[])
        for (index, item) in enumerate(comments)
            if item.id == String(id)
                comments[index] = TypstComment(item.id, item.page, item.x, item.y, item.width, item.height, item.text, item.author, Bool(resolved), item.created_at)
                return comments[index]
            end
        end
    end
    nothing
end

function delete_comment!(project::TypstProject, id::AbstractString)
    removed = false
    lock(TYPST_LOCK) do
        comments = get!(TYPST_COMMENTS, project.pdf_id, TypstComment[])
        before = length(comments)
        filter!(comment -> comment.id != String(id), comments)
        removed = length(comments) != before
    end
    removed && _save_comments(project)
    removed
end

function close_typst_project!(project::TypstProject)
    lock(TYPST_LOCK) do
        Base.delete!(TYPST_PROJECTS, project.id)
        Base.delete!(TYPST_COMMENTS, project.pdf_id)
    end
    try
        FlootyPDF.close_pdf!(typst_pdf(project))
    catch
    end
    try
        FlootyEditor.close_editor!(typst_editor(project))
    catch
    end
    project.status = "closed"
    project
end

end # module FlootyTypst
