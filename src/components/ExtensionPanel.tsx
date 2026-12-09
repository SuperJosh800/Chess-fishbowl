/** Download link and install steps for the "Review in Fishbowl" Chrome extension. */
export function ExtensionPanel() {
  return (
    <section className="panel extension">
      <details>
        <summary>Get the browser extension</summary>
        <p className="muted small">
          Adds a <strong>Review in Fishbowl</strong> button to chess.com game pages. Works in Chrome, Edge and Brave.
        </p>
        <ol className="small">
          <li>
            <a href="/fishbowl-extension.zip" download>Download the extension</a> and unzip it.
          </li>
          <li>
            Open <code>chrome://extensions</code> (Edge: <code>edge://extensions</code>).
          </li>
          <li>Turn on <strong>Developer mode</strong> in the top corner.</li>
          <li>
            Click <strong>Load unpacked</strong> and choose the unzipped <code>chess-fishbowl-extension</code> folder.
          </li>
        </ol>
        <p className="muted small">To update later, download it again, replace the folder, and press the extension's refresh icon.</p>
      </details>
    </section>
  )
}
