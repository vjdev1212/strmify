# Strmify

Strmify is your streaming companion for discovering and streaming movies and TV shows through various add-on sources and third-party integrations. Find, search, and play content using your preferred media player.

---

## Components

1. **TMDB** – Provides comprehensive metadata that powers the application
2. **Add-ons** – Provide torrent sources and direct streaming links
3. **rqbit** – Streams and downloads torrents directly on the device
4. **Media Players** – Support a wide variety of playback formats

---

## About Strmify

Strmify combines compatible add-on sources with on-device torrent streaming and downloads through rqbit. No separate torrent server is required.

### Content Discovery

Instead of relying on addon catalogues, Strmify provides content discovery through:

- **TMDB API** – Powers popular, trending, and genre-specific catalogues.

## Download
[![Get it on Google Play](https://img.shields.io/badge/Google_Play-414141?style=for-the-badge&logo=google-play&logoColor=white)](https://play.google.com/store/apps/details?id=com.vijayyuvi.strmify)
[![Install via AltStore](https://img.shields.io/badge/AltStore-4CAF50?style=for-the-badge&logo=apple&logoColor=white)](https://intradeus.github.io/http-protocol-redirector/?r=altstore://source?url=https://raw.githubusercontent.com/vjdev1212/strmify/refs/heads/main/sources/sidestore-source.json)
[![Install via SideStore](https://img.shields.io/badge/SideStore-A020F0?style=for-the-badge&logo=apple&logoColor=white)](https://intradeus.github.io/http-protocol-redirector/?r=sidestore://source?url=https://raw.githubusercontent.com/vjdev1212/strmify/refs/heads/main/sources/sidestore-source.json)
[![Add Source URL](https://img.shields.io/badge/Add_Source_URL-0078D4?style=for-the-badge&logo=link&logoColor=white)](https://raw.githubusercontent.com/vjdev1212/strmify/refs/heads/main/sources/sidestore-source.json)

Or download directly from [GitHub Releases](https://github.com/vjdev1212/strmify/releases)

---

## Screenshots

### Mobile

<p align="center">
  <img src="https://raw.githubusercontent.com/vjdev1212/strmify/refs/heads/main/Strmify-screenshots/iPhone/1-Home%20Screen.png" width="18%" />
  <img src="https://raw.githubusercontent.com/vjdev1212/strmify/refs/heads/main/Strmify-screenshots/iPhone/2-Movie-Details.png" width="18%" />
  <img src="https://raw.githubusercontent.com/vjdev1212/strmify/refs/heads/main/Strmify-screenshots/iPhone/3-TV-Details.png" width="18%" />
  <img src="https://raw.githubusercontent.com/vjdev1212/strmify/refs/heads/main/Strmify-screenshots/iPhone/4-Search.png" width="18%" />
  <img src="https://raw.githubusercontent.com/vjdev1212/strmify/refs/heads/main/Strmify-screenshots/iPhone/5-Carousel.png" width="18%" />  
</p>

### Tablet

<p align="center">
  <img src="https://raw.githubusercontent.com/vjdev1212/strmify/refs/heads/main/Strmify-screenshots/iPad%20Air/1-HomeScreen.png" width="49%" />
  <img src="https://raw.githubusercontent.com/vjdev1212/strmify/refs/heads/main/Strmify-screenshots/iPad%20Air/2-Movie-Details.png" width="49%" />
  <img src="https://raw.githubusercontent.com/vjdev1212/strmify/refs/heads/main/Strmify-screenshots/iPad%20Air/3-TV-Details.png" width="49%" />
  <img src="https://raw.githubusercontent.com/vjdev1212/strmify/refs/heads/main/Strmify-screenshots/iPad%20Air/4-Search.png" width="49%" />
</p>

---

## Credits

- [The Movie Database (TMDB)](https://www.themoviedb.org) - Movie and TV metadata, posters, and artwork. This product uses the TMDB API but is not endorsed or certified by TMDB.
- [rqbit](https://github.com/ikatson/rqbit) - On-device torrent streaming and downloads. Thanks to ikatson and the rqbit contributors.

---

## For Developers: Addon Documentation

### Overview

Strmify addons provide streaming sources for movies and series through a standardized API. Addons can serve both direct streams and torrent-based streams.

---

### Manifest Endpoint

**URL Pattern:** `{addonurl}/manifest.json`  
**Example:** `https://torrentio.strem.fun/manifest.json`

#### Required Properties

| Property | Type | Description |
|----------|------|-------------|
| `id` | string | Unique identifier for the addon |
| `version` | string | Addon version |
| `name` | string | Display name of the addon |
| `description` | string | Brief description of the addon |
| `types` | array | Supported content types: `["movie", "series"]` |

#### Optional Properties

| Property | Type | Description |
|----------|------|-------------|
| `logo` | string | URL to addon logo image |
| `behaviorHints.configurable` | boolean | Whether addon supports configuration |

#### Example Response
```json
{
  "id": "com.example.media",
  "version": "1.0.0",
  "name": "Example Media",
  "description": "An add-on for movies and series.",
  "types": ["movie", "series"],
  "behaviorHints": {
    "configurable": true
  },
  "logo": "https://i.ibb.co/8DVXvP3/icon-152x152.png"
}
```

---

### Stream Endpoint

### Movies

**URL Pattern:** `{addonurl}/stream/<type>/<imdbid>.json`  
**Example:** `https://torrentio.strem.fun/stream/movie/tt6105098.json`

### TV Shows

**URL Pattern:** `{addonurl}/stream/<type>/<imdbid>:<season>:<episode>.json` 
**Encoded URL Pattern:** `{addonurl}/stream/<type>/<imdbid>%3A<season>%3A<episode>.json`  
**Example:** `https://torrentio.strem.fun/stream/series/tt6105098%3A1%3A1.json`

#### Parameters

| Parameter | Description | Example |
|-----------|-------------|---------|
| `<type>` | Content type | `movie` or `series` |
| `<imdbid>` | IMDb ID | `tt6105098` |
| `<season>` | Season | `1` |
| `<episode>` | Episode | `8` |

---

### Stream Types

#### 1. Torrent Streams

Torrent streams use an `infoHash`, `magnet`, or `magnetLink` with embedded rqbit; no external server is needed.
Playback fetches and caches requested pieces, while Download saves the selected movie or episode.
Torrent downloads can play before completion; startup and seeking depend on available peers.
Keep Strmify in the foreground. Torrent connections may upload data to other peers.

**Required Properties:**

| Property | Type | Description |
|----------|------|-------------|
| `infoHash` or `magnet` | string | Either infohash or magnet link (at least one required) |
| `name` | string | Source/quality identifier |
| `title` | string | Detailed stream information |

**Example Response:**
```json
{
  "streams": [
    {
      "name": "Torrentio\n4k HDR",
      "title": "The Lion King 2019.MULTi.UHD.BluRay.2160p.TrueHD.Atmos.7.1.HEVC-DDR\n👤 11 💾 18.79 GB ⚙️ 1337x\nMulti Audio",
      "infoHash": "<infohash>"
    },
    {
      "name": "Torrentio\n4k HDR",
      "title": "The Lion King 2019 4K UHD BluRay 2160p HDR10 DTS-HD MA TrueHD 7.1 Atmos x265-MgB\n👤 8 💾 20.63 GB ⚙️ 1337x",
      "magnet": "<magnetLink>"
    }
  ]
}
```

---

#### 2. Direct Streams

Direct streams play an HTTP/HTTPS video `url` without using the torrent engine.
Download saves supported video files to Library > Downloads; local playback is available after completion.
Transfers pause when the app leaves the foreground and can be resumed from the download menu.
HLS, DASH, embedded pages, and DRM-protected media are not supported for direct-file downloads.

**Required Properties:**

| Property | Type | Description |
|----------|------|-------------|
| `url` | string | Direct streaming URL |
| `name` | string | Source/quality identifier |
| `title` or `description` | string | Detailed stream information (title preferred) |

**Example Response:**
```json
{
  "streams": [
    {
      "name": "Torrentio\n4k HDR",
      "title": "The Lion King 2019.MULTi.UHD.BluRay.2160p.TrueHD.Atmos.7.1.HEVC-DDR\n👤 11 💾 18.79 GB ⚙️ 1337x\nMulti Audio",
      "url": "<url>"
    },
    {
      "name": "Torrentio\n4k HDR",
      "title": "The Lion King 2019 4K UHD BluRay 2160p HDR10 DTS-HD MA TrueHD 7.1 Atmos x265-MgB\n👤 8 💾 20.63 GB ⚙️ 1337x",
      "url": "<url>"
    }
  ]
}
```

---

### Important Notes

- **Torrent Streams:** Both `infoHash` and `magnet` are supported. Provide at least one
- **Torrent Engine:** rqbit runs on-device. Streaming and downloads are foreground-only; no external server configuration is needed
- **Stream Format:** Strmify handles both torrent and direct stream formats automatically
