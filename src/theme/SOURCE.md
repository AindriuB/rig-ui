# Copied from rig-site

Repository: github.com/AindriuB/rig-site
Commit: ae9950fb0a343f9ad7e6d1429c1acab2e574637b

Every file below is copied unchanged unless a note says otherwise. Paths are
relative to the repository root.

| Copied to                                    | Source path                                              |
| -------------------------------------------- | -------------------------------------------------------- |
| `src/theme/tokens.css`                       | `site-src/theme/assets/tokens.css`                       |
| `src/theme/fonts.css`                        | `site-src/theme/assets/fonts.css`                        |
| `src/theme/fonts/IBMPlexSans-Regular.woff2`  | `site-src/theme/assets/fonts/IBMPlexSans-Regular.woff2`  |
| `src/theme/fonts/IBMPlexSans-Italic.woff2`   | `site-src/theme/assets/fonts/IBMPlexSans-Italic.woff2`   |
| `src/theme/fonts/IBMPlexSans-SemiBold.woff2` | `site-src/theme/assets/fonts/IBMPlexSans-SemiBold.woff2` |
| `src/theme/fonts/IBMPlexMono-Regular.woff2`  | `site-src/theme/assets/fonts/IBMPlexMono-Regular.woff2`  |
| `src/theme/fonts/IBMPlexMono-SemiBold.woff2` | `site-src/theme/assets/fonts/IBMPlexMono-SemiBold.woff2` |
| `src/theme/fonts/LICENSE.txt`                | `site-src/theme/assets/fonts/LICENSE.txt`                |
| `public/favicon.svg`                         | `site-src/theme/assets/brand/favicon.svg`                |

The three-dot mark in `src/ui/Mark.tsx` redraws `site-src/theme/assets/brand/mark.svg`
(same commit) with theme variables instead of fixed colours.

`tokens.css` must stay byte-identical to the source; rig-ui's own variables live
in `app.css`.
