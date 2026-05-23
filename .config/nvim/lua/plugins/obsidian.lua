return {
	"obsidian-nvim/obsidian.nvim",
	version = "*",
	lazy = true,
	ft = "markdown",
	dependencies = {
		"nvim-lua/plenary.nvim",
		"ibhagwan/fzf-lua",
	},
	keys = {
		{ "<leader>ov", "<cmd>Obsidian workspace<cr>", desc = "Switch Obsidian vault" },
		{ "<leader>os", "<cmd>Obsidian search<cr>", desc = "Search in vault " },
		{ "<leader>op", "<cmd>Obsidian quick_switch<cr>", desc = "Search for files in vault" },
		{ "<leader>on", "<cmd>Obsidian new<cr>", desc = "Create new note" },
		{
			"<leader>ow",
			function()
				local week = os.date("%G-W%V")
				local path = vim.fn.expand("~/Vaults/Benjamin/notes/weekly/" .. week .. ".md")
				vim.fn.mkdir(vim.fn.fnamemodify(path, ":h"), "p")
				vim.cmd("edit " .. vim.fn.fnameescape(path))
			end,
			desc = "Open weekly note",
		},
		{ "<leader>ot", "<cmd>Obsidian toggle_checkbox<cr>", desc = "Toggle checkbox" },
	},
	opts = {
		legacy_commands = false,
		checkbox = {
			order = { " ", "x" },
			create_new = true,
		},

		workspaces = {
			{
				name = "personal",
				path = "~/Vaults/Benjamin",
			},
			{
				name = "shared",
				path = "~/Vaults/Shared",
			},
		},
	},
}
