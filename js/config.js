/*
 * HOME TV — settings you can edit.
 * After editing, push to GitHub and the TV picks it up on next open
 * (press the "Refresh" item in the menu, or wait for the cache to expire).
 */
window.TV_CONFIG = {
  appName: 'HOME TV',

  // Language playlists. Each one becomes a tab + a row on Home.
  // More languages: https://github.com/iptv-org/iptv/blob/master/PLAYLISTS.md
  languages: [
    { id: 'tam', label: 'Tamil',     url: 'https://iptv-org.github.io/iptv/languages/tam.m3u' },
    { id: 'mal', label: 'Malayalam', url: 'https://iptv-org.github.io/iptv/languages/mal.m3u' },
    { id: 'hin', label: 'Hindi',     url: 'https://iptv-org.github.io/iptv/languages/hin.m3u' }
  ],

  // Country playlist (the "India" tab).
  country: { id: 'in', label: 'India', url: 'https://iptv-org.github.io/iptv/countries/in.m3u' },

  // Your own channels (optional). Add entries to my-channels.m3u in this folder.
  extraPlaylist: 'my-channels.m3u',

  // How long (hours) the TV keeps the channel list before downloading it again.
  cacheHours: 6,

  // Order of category rows. Categories not listed here come after, A–Z.
  categoryOrder: ['Entertainment', 'Movies', 'News', 'Music', 'Kids', 'Animation',
                  'Sports', 'Comedy', 'Documentary', 'Lifestyle', 'Business',
                  'Education', 'Religious', 'General'],

  // Hide channels whose name contains any of these words (case-insensitive).
  hideNamesContaining: [],

  // Hide whole categories.
  hideCategories: ['Undefined', 'Legislative'],

  // Channels shown first in the big banner on Home (matched by name, partial is fine).
  featured: ['Sun', 'Asianet', 'Zee', 'Aaj Tak', 'Vijay', 'Mazhavil', 'Colors', 'KTV', 'Surya', 'Kairali'],

  // Picture quality. 'best' = always play the highest resolution the channel offers.
  // 'auto' = start at the highest, but drop down if the internet is slow (less buffering).
  // Switch while watching with the GREEN button on the remote.
  quality: 'best',

  // Use the app's own HLS player (lets us choose quality). If a channel fails with it,
  // the TV's built-in player is tried automatically. Set false to use the TV player first.
  preferHls: true,

  // Seconds to wait for a stream before showing "not available".
  streamTimeoutSec: 20,

  // Max cards per row on Home before the "See all" card.
  rowLimit: 30
};
