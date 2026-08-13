local M = {}

function M.setup(grp)
    vim.api.nvim_create_autocmd({ "BufNewFile", "BufRead" }, {
        group = grp,
        pattern = { "*.ts", "*.js", "*.tsx", "*.jsx" },
        callback = function(ev)
            vim.treesitter.start(ev.buf)
        end,
    })
end

return M
