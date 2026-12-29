# Privacy Policy — Review Media Exporter

**Last updated:** 2026-12-30

Review Media Exporter is designed to work **100% locally in your browser**.

## 1. Data Collection & Transmission
- We **do not** collect, transmit, sell, or store any personal data, browsing history, product URLs, review contents, or downloaded files on external servers.
- The extension makes **no** network requests to developer-controlled servers, analytics platforms, or advertising networks.

## 2. Permissions Used
- **`activeTab`**: Grants temporary access to the active tab *only* when you explicitly click the extension icon and trigger a scan.
- **`scripting`**: Injects the local review-media scanner (`content-bundle.js`) into the active tab on demand after you trigger a scan.
- **`downloads`**: Saves the media files you select directly to your computer through Chrome's native download manager and tracks completion/error state locally.
- **Optional host permissions** (Amazon/AliExpress image CDNs): requested only when you click ZIP, to fetch selected media and pack it locally. Declining disables ZIP only.
- **`storage`**:
  - `chrome.storage.local`: Saves your local UI preferences (image/video toggle, minimum star filter).
  - `chrome.storage.session`: Temporarily stores the current tab's active download batch progress so closing and reopening the popup does not lose status. Cleared automatically when the browser session ends.

## 3. Third-Party Sites & User-Generated Content
- When you download a media file, your browser fetches it directly from the originating website's CDN using Chrome's native download stack.
- Review images and videos belong to their respective owners and reviewers. You are responsible for ensuring your use complies with applicable copyright, privacy laws, and the terms of service of the websites you visit.

## 4. Exports
Metadata CSV/ZIP are generated locally and exclude reviewer names and review text.

## 5. Contact
For privacy questions or support, please contact the developer via the Chrome Web Store listing support channel.
