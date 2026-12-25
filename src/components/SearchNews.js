// What Search shows before anything is typed: the latest football news as swipeable carousels.
import { h, text } from "../utils/h.js";
import { getNews, timeAgo, rememberArticle } from "../api/newsApi.js";
import { articlePath } from "../newsArticle.js";
import { showPhotos } from "../perf.js";

const RAILS = [{ tag: "transfers", title: "Transfer talk" }, { tag: "premierleague", title: "Premier League" }, { tag: "championsleague", title: "Champions League" }];

function card(article, big) {
  rememberArticle(article);
  const photo = article.image && showPhotos();
  return h("a", { className: "sn-card" + (big ? " sn-big" : ""), href: articlePath(article), "aria-label": article.title }, [
    h("span", { className: "sn-photo" }, [
      h("i", { "data-lucide": "newspaper" }),
      photo ? h("img", { src: article.image, alt: "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer", onError: (e) => e.target.remove() }) : null,
    ]),
    h("span", { className: "sn-copy" }, [
      text("strong", {}, article.title),
      text("small", {}, [article.source, timeAgo(article.publishedAt)].filter(Boolean).join(", ")),
    ]),
  ]);
}

const track = (children, label, cls = "") => h("div", { className: "sn-track " + cls, role: "group", "aria-label": label }, children);
const heading = (title, tag) => h("div", { className: "sn-head" }, [
  text("h2", {}, title),
  h("a", { href: tag ? "/news?tag=" + tag : "/news", "aria-label": "See all: " + title }, "See all"),
]);

// The lead carousel, with dots that follow the swipe.
function lead(articles) {
  const slides = articles.map((a) => card(a, true));
  const row = track(slides, "Top stories", "sn-lead");
  const dots = articles.length > 1 ? h("div", { className: "sn-dots", "aria-hidden": "true" }, articles.map((_, i) => h("span", { className: i === 0 ? "on" : "" }))) : null;
  if (dots) row.addEventListener("scroll", () => {
    const step = row.scrollWidth / articles.length;
    const at = row.scrollLeft + row.clientWidth >= row.scrollWidth - 4 ? articles.length - 1 : Math.round(row.scrollLeft / step);
    Array.from(dots.children).forEach((d, i) => d.classList.toggle("on", i === at));
  }, { passive: true });
  return [row, dots];
}

export function SearchNews() {
  const root = h("div", { className: "sn" });
  const seen = new Set();
  const fresh = (list) => list.filter((a) => !seen.has(a.id) && seen.add(a.id));

  // A topic row asks for its stories only when it is about to be seen, to save the news allowance.
  function rail({ tag, title }) {
    const slot = h("section", { className: "sn-rail" }, [heading(title, tag), track([h("span", { className: "sn-card sn-loading" }), h("span", { className: "sn-card sn-loading" })], title)]);
    const load = () => getNews(1, tag).then(({ articles }) => {
      const list = fresh(articles);
      if (list.length) slot.replaceChildren(heading(title, tag), track(list.map((a) => card(a)), title));
      else slot.remove();
    }).catch(() => slot.remove());
    if (typeof IntersectionObserver !== "function") load();
    else {
      const seenBy = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { seenBy.disconnect(); load(); } }, { rootMargin: "120px" });
      seenBy.observe(slot);
    }
    return slot;
  }

  function load() {
    root.replaceChildren(h("span", { className: "sn-card sn-big sn-loading" }));
    // Page 2 only adds to the carousel, so its failure doesn't matter.
    Promise.all([getNews(1), getNews(2).catch(() => ({ articles: [] }))]).then(([one, two]) => {
      const all = fresh([...one.articles, ...two.articles]);
      const latest = all.slice(5);
      root.replaceChildren(...[
        ...(all.length ? [heading("Latest news"), ...lead(all.slice(0, 5))] : []),
        latest.length ? h("section", { className: "sn-rail" }, [heading("More headlines"), track(latest.map((a) => card(a)), "More headlines")]) : null,
        ...RAILS.map(rail),
      ].filter(Boolean));
    }).catch(() => {
      root.replaceChildren(h("div", { className: "search-error", role: "alert" }, [
        text("p", {}, "News couldn't be loaded. You can still search."),
        h("button", { type: "button", className: "secondary-button", onClick: load }, "Try again"),
      ]));
    });
  }
  load();
  return root;
}
