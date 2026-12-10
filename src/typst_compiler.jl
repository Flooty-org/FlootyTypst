module TypstCompiler

using Dates
using SHA
using Typst_jll

export TypstCompilationResult, TypstDiagnostic, compile_typst_file, compile_typst_bytes

struct TypstDiagnostic
    severity::Symbol
    message::String
    file::String
    line::Int
    column::Int
end

struct TypstCompilationResult
    success::Bool
    bytes::Union{Vector{UInt8}, Nothing}
    diagnostics::Vector{TypstDiagnostic}
    duration_ms::Float64
    cache_hit::Bool
    command_output::String
    error::String
end

struct CacheEntry
    key::String
    bytes::Vector{UInt8}
    compiled_at::DateTime
end

const PDF_CACHE = CacheEntry[]
const CACHE_LIMIT = 24

function cache_key(text::String, root::AbstractString)
    bytes2hex(SHA.sha256(text)) * ":" * bytes2hex(SHA.sha256(root))
end

function parse_diagnostics(output::AbstractString, main_file::AbstractString)
    result = TypstDiagnostic[]
    for raw in eachline(IOBuffer(output))
        line = strip(raw)
        isempty(line) && continue
        severity = occursin(r"^error"i, line) ? :error : occursin(r"^warning"i, line) ? :warning : :note
        m = match(r"^(?<severity>error|warning|note):\s*(?<message>.*?)(?:\s+(?<file>[^\s]+):(?<line>\d+)(?::(?<column>\d+))?)?$"i, line)
        if m === nothing
            push!(result, TypstDiagnostic(severity, line, main_file, 0, 0))
            continue
        end
        file_value = String(isnothing(m[:file]) ? main_file : m[:file])
        line_value = try Int(isnothing(m[:line]) ? "0" : m[:line]) catch; 0 end
        col_value = try Int(isnothing(m[:column]) ? "0" : m[:column]) catch; 0 end
        push!(result, TypstDiagnostic(Symbol(lowercase(String(m[:severity]))), String(m[:message]), file_value, line_value, col_value))
    end
    result
end

function run_compile(input_path::AbstractString, output_path::AbstractString; root::AbstractString)
    stdout_buffer = IOBuffer()
    stderr_buffer = IOBuffer()
    cmd = `$(Typst_jll.typst()) compile --root $(root) $(input_path) $(output_path)`
    process = run(pipeline(cmd; stdout = stdout_buffer, stderr = stderr_buffer, stdin = devnull); wait = false)
    started = time()
    while process_running(process)
        time() - started > 60 && (kill(process); return (false, String(take!(stdout_buffer)), String(take!(stderr_buffer)), "Compilation timed out after 60 seconds"))
        sleep(0.05)
    end
    output = String(take!(stdout_buffer)) * String(take!(stderr_buffer))
    return (success(process), String(take!(stdout_buffer)), String(take!(stderr_buffer)), output)
end

function compile_typst_file(main_path::AbstractString)
    isfile(main_path) || throw(ArgumentError("Typst file does not exist: $main_path"))
    text = read(main_path, String)
    root = dirname(main_path)
    key = cache_key(text, root)
    cached = findfirst(entry -> entry.key == key, PDF_CACHE)
    if cached !== nothing
        entry = PDF_CACHE[cached]
        return TypstCompilationResult(true, copy(entry.bytes), TypstDiagnostic[], 0.0, true, "", "")
    end
    temp = mktempdir()
    try
        output = joinpath(temp, splitext(basename(main_path))[1] * ".pdf")
        started = time()
        ok, stdout_out, stderr_out, combined = run_compile(main_path, output; root = root)
        duration = (time() - started) * 1000
        diagnostics = parse_diagnostics(combined, main_path)
        if !ok
            err = isempty(strip(combined)) ? "Typst compiler returned an error" : combined
            return TypstCompilationResult(false, nothing, diagnostics, duration, false, combined, err)
        end
        isfile(output) || return TypstCompilationResult(false, nothing, diagnostics, duration, false, combined, "Generated PDF is missing")
        bytes = read(output)
        push!(PDF_CACHE, CacheEntry(key, bytes, now(UTC)))
        while length(PDF_CACHE) > CACHE_LIMIT
            popfirst!(PDF_CACHE)
        end
        return TypstCompilationResult(true, bytes, diagnostics, duration, false, combined, "")
    finally
        rm(temp; recursive = true, force = true)
    end
end

function compile_typst_bytes(source::AbstractString, name::AbstractString, root::AbstractString)
    temp = mktempdir()
    try
        input = joinpath(temp, String(name))
        write(input, source)
        return compile_typst_file(input)
    finally
        rm(temp; recursive = true, force = true)
    end
end

end # module TypstCompiler
