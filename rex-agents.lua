-- Lists every terminal whose programs have reported a status, with what runs in front
-- of it. Run with `rex do`, which prints the returned table as JSON.

local terminal = "com.superlogical.terminal"
local found = {}

for _, session in ipairs(assert(rex.call("session.list")).sessions) do
  -- A script may only read the sessions it is attached to. A session or terminal that
  -- cannot be read, such as one on a host that is not answering, is skipped so that it
  -- does not block sends to the others.
  rex.call("session.attach", { session_id = session.session_id })
  local listed = rex.call("session.list_blocks", { session_id = session.session_id })

  for _, block in ipairs(listed and listed.blocks or {}) do
    if block.creator_name == terminal then
      local ids = { session_id = session.session_id, block_id = block.block_id }
      local status = rex.block.call(terminal, "program_status", ids)

      if status and #status.records > 0 then
        local process = rex.block.call(terminal, "process", ids)
        if process then
          table.insert(found, {
            session_id = session.session_id,
            block_id = block.block_id,
            records = status.records,
            foreground = process.foreground,
          })
        end
      end
    end
  end
end

return found
