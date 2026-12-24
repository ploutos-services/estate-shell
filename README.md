# estate-shell

The page shell our applications share: plain CSS and JavaScript, no framework and no build step.

| Folder | What it is |
|---|---|
| `estate/titlebar` | the bar at the top of every page |
| `estate/table` | one table markup, sortable, searchable and copyable, for any renderer |
| `estate/form` | form fields |
| `estate/tip`, `estate/hover` | tips, and cards shown on hover |
| `estate/print` | how a page prints |
| `estate/save` | two buttons on every drawing that save it as a PNG or an SVG |
| `estate/icons` | one icon per action, from Heroicons |
| `estate/weather` | a small weather page |
| `estate/vendor`, `suncalc` | the two libraries they load |
| `packages` | builds `@ploutosservices/estate-table` and `@ploutosservices/estate-print` |

Serve the repository's root as static files and link what a page needs, for example
`/estate/table/estate-table.css`. Our own site serves these files from a pinned commit of this repository.

Apache-2.0; see `LICENSE` and `NOTICE`.
