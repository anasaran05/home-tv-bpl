# HOME TV

A Netflix-style live TV player for the LG webOS TV (works in any browser too).
It plays free, publicly available channels from the [iptv-org](https://github.com/iptv-org/iptv) playlists:
**Tamil, Malayalam, Hindi and India**.

The TV runs it on its own. The Mac is only used to edit and publish changes.

## How it runs on the TV

The app is a static website hosted on **GitHub Pages**. The TV's **Web Browser** opens it, and
it downloads the channel lists straight from iptv-org. You don't need the Mac or a server.

**First time on the TV:**
1. Open **Web Browser** on the LG TV.
2. Go to the app URL (see "Live URL" below).
3. Bookmark it (browser menu → **Add to Bookmarks**), or set it as the browser's start page
   so it opens straight away.

## Remote control

| Where | Button | Does |
|---|---|---|
| Browsing | ◀ ▶ ▲ ▼ | Move around |
| Browsing | OK | Play channel / open tab / "See all" |
| Browsing | **Red ●** | Add / remove from My List |
| Home banner | **All Channels** button | Open every channel in one grid (also in the top menu) |
| All Channels | ▲ to the filter buttons, OK | Show only Tamil / Malayalam / Hindi / India / a category |
| Browsing | BACK | Go back / jump to the top menu |
| Watching | ▲ ▼ or **CH + / CH −** | Previous / next channel |
| Watching | OK or ◀ | Channel list (▲ ▼ to pick, OK to play) |
| Watching | **Red ●** | Add / remove from My List |
| Watching | **Green ●** | Quality: **Best** (always highest resolution) ↔ **Auto** (drops down on slow internet) |
| Watching | BACK | Stop and return |

The Magic Remote pointer and scroll wheel also work.

## Files

| File | What it is |
|---|---|
| `index.html` | Page layout |
| `css/style.css` | All styling (colours at the top under `:root`) |
| `js/config.js` | **Settings: edit this one.** Languages, playlists, hidden categories, featured channels |
| `js/app.js` | App logic (navigation, player, data) |
| `my-channels.m3u` | Add your own extra channels here |
| `vendor/hls.min.js` | Video streaming library (hls.js 1.5.20) |

## Common fixes / changes

- **Add another language** (for example Telugu): in `js/config.js`, add
  `{ id: 'tel', label: 'Telugu', url: 'https://iptv-org.github.io/iptv/languages/tel.m3u' }`
  to `languages`. All playlist links are in [PLAYLISTS.md](https://github.com/iptv-org/iptv/blob/master/PLAYLISTS.md).
- **Hide a channel**: add part of its name to `hideNamesContaining`.
- **Hide a category row**: add it to `hideCategories`.
- **Change the banner channels**: edit `featured`.
- **Add your own channel**: add two lines to `my-channels.m3u` (the format is in the file).
- **A channel won't play**: the stream is usually offline or blocked in your country. The app marks it
  (faded card) and moves it to the end of its row for 24 hours. The iptv-org list updates daily.
- **New channels aren't showing**: open **Refresh** in the top menu (the list is also re-downloaded
  every 6 hours, set by `cacheHours`).

## Test on the Mac

```bash
cd "home tv"   # the project folder
python3 -m http.server 8765
# open http://localhost:8765  (arrow keys = remote, Enter = OK, Esc = Back, F = red button)
```

## Publish changes to the TV

```bash
git add -A && git commit -m "Update" && git push
```
GitHub Pages updates in about 1 minute. On the TV, reload the page.

## Live URL

_(filled in after the first deploy)_
