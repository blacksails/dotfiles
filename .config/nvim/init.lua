vim.opt.rtp:prepend(vim.fn.stdpath("data") .. "/lazy/lazy.nvim")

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
