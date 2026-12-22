-- Migrated from kitty.conf; zellij excluded by request. cmd+k keeps Rex's default.
rex.bind("cmd+d", "pane.close") -- kitty.conf:2632
rex.bind("shift+cmd+right", "client.tab.move", { direction = "forward" }) -- kitty.conf:2633
rex.bind("shift+cmd+left", "client.tab.move", { direction = "backward" }) -- kitty.conf:2634

-- Share Neovim's managed navigator; pass Ctrl-h/j/k/l through to editor splits.
local ok, err = pcall(function()
    local data = os.getenv("XDG_DATA_HOME") or (os.getenv("HOME") .. "/.local/share")
    dofile(data .. "/nvim/lazy/rex-navigator.nvim/rex/navigator.lua").setup({ wrap = false })
end)
if not ok then
    rex.log("warn", "rex-navigator not loaded: " .. tostring(err))
end

-- Kitty selects tab 9; Rex's default selects the last tab instead.
rex.bind("cmd+9", "client.tab.goto", { index = 9 }) -- kitty.conf:2654
