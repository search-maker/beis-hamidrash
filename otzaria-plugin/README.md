# בית המדרש הערוך – תוסף אוצריא (0.1.0 beta)

- Source files in this directory; distributed package: public/otzaria/beis-hamidrash-0.1.0.otzplugin.
- Installation page: https://beis-hamidrash.pages.dev/otzaria/
- Requires Otzaria >= 0.9.98.3; SDK 1.x.
- Live anonymous GET requests use the existing public APIs, through the official native network.fetchStream. No login token, cookies, private messages, writes or stored reading history. The current reference remains local unless the user explicitly submits a search.
- External network approval required for the exact five URL prefixes in manifest.json: request addition to Otzaria/otzaria's dev/plugin_network_allowlist.txt. Until approved, the plugin handles the error and offers opening the original website via app.openUrl.
- Writing, editing, sign-in, administrative operations and exact resource/proof detail open the original site. No weakened CSP, framing, CORS, CSRF or authentication.
- Use Otzaria's official pack-plugin command to repackage after changes; update the filename, install page and tests when version changes. The included archive is ZIP (stored entries, UTF-8), with manifest at root. Tests ensure every packaged file matches current sources byte-for-byte.
- Local host validation and smoke test still required: install, grant and deny permissions, open site, directory, search including no results and pagination, open chapter/branch, activity, click Hebrew reference, ambiguous reference choice, absent source, offline/reconnect, dark theme, navigate to other book then search, browser sign-in/return. Do not claim store acceptance or full WebView compatibility until checked.
- Upstream SDK docs: https://github.com/Otzaria/otzaria/tree/dev/docs/plugin-sdk
