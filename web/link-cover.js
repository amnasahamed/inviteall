// Fetch only the invitation and its declared artwork. WebViews stay offline.
// The phone returns an inert HTML prefix or a downsampled JPEG, never a page to load.
const linkCover = (() => {
  const waiting = new Map(), active = new Set(), retryAfter = new Map();
  const session = Date.now().toString(36);
  let serial = 0;

  function publicUrl(value, base) {
    if (!value || value.length > 8192) return "";
    try {
      const u = new URL(value, base);
      if (u.protocol !== "https:" || u.username || u.password || u.port ||
          !/\.[a-z][a-z0-9-]*$/i.test(u.hostname) ||
          /\.(local|localhost|internal|lan|home|arpa)$/i.test(u.hostname)) return "";
      u.hash = "";
      return u.href;
    } catch { return ""; }
  }
  function imageUrls(html, pageUrl) {
    // Template content is inert. Never attach remote markup to the document.
    const doc = document.createElement("template");
    doc.innerHTML = html;
    const base = publicUrl(doc.content.querySelector("base[href]")?.getAttribute("href"), pageUrl) || pageUrl;
    const images = [];
    for (const tag of doc.content.querySelectorAll("meta[content]")) {
      const key = (tag.getAttribute("property") || tag.name).trim().toLowerCase();
      if (!["og:image", "og:image:url", "og:image:secure_url"].includes(key)) continue;
      const url = publicUrl(tag.content.trim(), base);
      if (url && !images.includes(url)) images.push(url);
      if (images.length === 3) break;
    }
    return images;
  }
  function request(url, image) {
    return new Promise(resolve => {
      const id = session + "-" + ++serial;
      const timer = setTimeout(() => waiting.get(id)?.(null), 15000);
      waiting.set(id, data => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve(data);
      });
      native("linkCover", { id, url, image });
    });
  }
  async function fetchPart(url, image) {
    for (let i = 0; i <= 4 && url && !blocked; i++) {
      const result = await request(url, image);
      if (!result?.redirect) return { url, data: result?.data };
      url = publicUrl(result.redirect, url);
    }
    return {};
  }
  function targets(url) {
    return [...state.events, state.work, draft].filter(e => e && !e.photo && publicUrl(e.url) === url);
  }
  async function load(url) {
    active.add(url);
    try {
      const page = await fetchPart(url, false);
      if (!page.data || blocked || !targets(url).length) return;
      for (const candidate of imageUrls(page.data, page.url)) {
        const { data } = await fetchPart(candidate, true);
        if (blocked || !targets(url).length) return;
        if (!data || !/^\/9j\/[a-z0-9+/=]+$/i.test(data)) continue;
        const src = "data:image/jpeg;base64," + data;
        for (const e of targets(url)) e.linkCover = { url, src };
        // Preserve form focus, scroll, active sheets and the guest queue.
        for (const card of document.querySelectorAll(".station[data-link-cover]")) {
          if (card.dataset.linkCover !== url || card.classList.contains("picture")) continue;
          const img = new Image();
          img.alt = "";
          img.src = src;
          card.prepend(img);
          card.classList.add("picture");
        }
        save();
        return;
      }
    } finally {
      active.delete(url);
      retryAfter.set(url, Date.now() + 60000);
      pump();
    }
  }
  function pump() {
    if (blocked || !ready) return;
    const events = page === "form" ? [draft] : page === "home" ? state.events : [];
    const displayed = new Set([...document.querySelectorAll(".wedding .station[data-link-cover]")]
      .map(card => card.dataset.linkCover));
    for (const e of events) {
      if (active.size >= 2) return;
      if (!e || e.photo) continue;
      const url = publicUrl(e.url);
      if (!url || e.linkCover?.url === url || active.has(url) || retryAfter.get(url) > Date.now()) continue;
      if (page === "home" && !displayed.has(url)) continue;
      load(url);
    }
  }
  return { publicUrl, pump, receive: result => waiting.get(result?.id)?.(result) };
})();
