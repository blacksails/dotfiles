local lazypath = vim.fn.stdpath("data") .. "/lazy/lazy.nvim"
if not vim.uv.fs_stat(lazypath) then
    local output = vim.fn.system({
        "git",
        "clone",
        "--filter=blob:none",
        "--branch=stable",
        "https://github.com/folke/lazy.nvim.git",
        lazypath,
    })
    if vim.v.shell_error ~= 0 then
        error("Failed to clone lazy.nvim:\n" .. output)
    end
end
vim.opt.rtp:prepend(lazypath)

vim.g.mapleader = " "

-- Disable netrw, mini.files is the file explorer
vim.g.loaded_netrw = 1
vim.g.loaded_netrwPlugin = 1
require("lazy").setup({
    spec = {
        import = "plugins",
    },
    change_detection = {
        notify = false,
    },
})

require("autocmds.setup")
