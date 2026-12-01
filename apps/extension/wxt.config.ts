
import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
    modules: ["@wxt-dev/module-react"],

    manifest: {
        name: "MediaFetch",
        description:
            "Personal browser media detection and download manager.",
        version: "0.1.0",

        permissions: [
            "storage",
            "downloads",
            "activeTab",
            "scripting",
            "webRequest"
        ],

        optional_host_permissions: [
            "http://*/*",
            "https://*/*"
        ]
    },

    vite: () => ({
        plugins: [tailwindcss()]
    })
});
