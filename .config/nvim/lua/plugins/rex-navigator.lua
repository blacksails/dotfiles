return {
    "baggiponte/rex-navigator.nvim",
    main = "rex-navigator",
    lazy = false,
    keys = {
        { "<C-h>", function() require("rex-navigator").navigate("h") end, desc = "Move to left split or Rex pane" },
        { "<C-j>", function() require("rex-navigator").navigate("j") end, desc = "Move to below split or Rex pane" },
        { "<C-k>", function() require("rex-navigator").navigate("k") end, desc = "Move to above split or Rex pane" },
        { "<C-l>", function() require("rex-navigator").navigate("l") end, desc = "Move to right split or Rex pane" },
    },
    opts = {
        mappings = false, -- Keep split navigation mapped outside Rex too.
        wrap = false,
    },
}
