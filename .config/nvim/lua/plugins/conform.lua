return {
	"stevearc/conform.nvim",
	opts = {
		formatters_by_ft = {
			lua = { "stylua" },
			go = function(bufnr)
				local path = vim.api.nvim_buf_get_name(bufnr)
				if path:find(vim.fn.expand("~/go/src/github.com/work/"), 1, true) then
					return { "goimports", "gofumpt" }
				end
				return { "goimports" }
			end,
		},
		format_on_save = function(bufnr)
			return { timeout_ms = 1000, lsp_format = "fallback" }
		end,
	},
}
