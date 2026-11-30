import { initCarousel } from './carousel.js';
import { initDownloads } from './downloads.js';

initCarousel();
initDownloads();

const heroZoo = document.getElementById("hero-zoo");
const heroObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      heroZoo.classList.toggle("paused", !entry.isIntersecting);
    });
  },
  { threshold: 0.3 },
);
heroObserver.observe(heroZoo);

document.querySelectorAll('a[href^="#"]').forEach((a) => {
  a.addEventListener("click", (e) => {
    const href = a.getAttribute("href");
    const t = href.length > 1 ? document.querySelector(href) : null;
    if (t) {
      e.preventDefault();
      t.scrollIntoView({ behavior: "smooth" });
    }
  });
});

document.querySelectorAll("pre:not(.no-copy)").forEach((pre) => {
  const btn = document.createElement("button");
  btn.className = "copy-btn";
  btn.textContent = "Copy";
  btn.addEventListener("click", () => {
    navigator.clipboard.writeText(pre.textContent.trim()).then(() => {
      btn.textContent = "Copied!";
      btn.classList.add("copied");
      setTimeout(() => {
        btn.textContent = "Copy";
        btn.classList.remove("copied");
      }, 1800);
    });
  });
  pre.appendChild(btn);
});

const tabBtns = document.querySelectorAll("#depTabs .tab-btn");
tabBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    tabBtns.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    document
      .querySelectorAll(".tab-panel")
      .forEach((p) => p.classList.remove("active"));
    document
      .getElementById("panel-" + btn.dataset.tab)
      .classList.add("active");
  });
});

const animated = new Set();
const observer = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const el = entry.target;
      const num = el.querySelector(".stat-num");
      if (!num || animated.has(num)) return;
      animated.add(num);
      const target = parseInt(num.textContent);
      if (isNaN(target)) return;
      const duration = 800;
      const start = performance.now();
      function tick(now) {
        const p = Math.min((now - start) / duration, 1);
        const eased = 1 - Math.pow(1 - p, 3);
        num.textContent = Math.round(target * eased);
        if (p < 1) requestAnimationFrame(tick);
        else num.textContent = target;
      }
      requestAnimationFrame(tick);
    });
  },
  { threshold: 0.5 },
);
observer.observe(document.querySelector(".stat-row"));

const NAV_TOGGLE = document.getElementById("nav-toggle");
const NAV_DRAWER = document.getElementById("nav-drawer");
const NAV_LINKS = document.querySelectorAll("[data-nav-link]");
const NAV_DL_BTN = document.getElementById("nav-dl-btn");

NAV_TOGGLE.addEventListener("click", () => {
  const open = NAV_TOGGLE.getAttribute("aria-expanded") === "true";
  NAV_TOGGLE.setAttribute("aria-expanded", !open);
  if (open) {
    NAV_DRAWER.setAttribute("hidden", "");
  } else {
    NAV_DRAWER.removeAttribute("hidden");
  }
});

NAV_LINKS.forEach((link) => {
  link.addEventListener("click", () => {
    NAV_TOGGLE.setAttribute("aria-expanded", "false");
    NAV_DRAWER.setAttribute("hidden", "");
  });
});

if (NAV_DL_BTN) {
  NAV_DL_BTN.addEventListener("click", () => {
    document
      .getElementById("report")
      .scrollIntoView({ behavior: "smooth" });
  });
}

const TOP_NAV = document.getElementById("top-nav");
function updateNavTheme() {
  const heroBottom = heroZoo.getBoundingClientRect().bottom;
  TOP_NAV.classList.toggle("nav-hero", heroBottom > 60);
}
window.addEventListener("scroll", updateNavTheme, { passive: true });
updateNavTheme();

(function initReveal() {
  const els = document.querySelectorAll("[data-reveal]");
  if (!els.length) return;

  const reduceMotion = matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const hasIO = typeof IntersectionObserver !== "undefined";

  if (reduceMotion || !hasIO) {
    els.forEach((el) => el.classList.add("reveal-visible"));
    return;
  }

  els.forEach((el) => el.classList.add("reveal-init"));

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("reveal-visible");
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.05, rootMargin: "0px 0px -10% 0px" },
  );

  els.forEach((el) => io.observe(el));
})();

const mockup = document.getElementById("zoo-mockup");
const search = mockup.querySelector(".m-search");
const grid = mockup.querySelector(".m-card-grid");
const cards = grid.querySelectorAll(".m-card");
const viewToggle = mockup.querySelector(".m-view-toggle");
const repoToggle = mockup.querySelector(".m-repo-toggle");
const repositories = document.getElementById("demo-repositories");
const empty = mockup.querySelector(".m-empty");
const favoriteCount = mockup.querySelector("[data-demo-favorite-count]");

function filterMockup() {
  const query = search.value.trim().toLowerCase();
  const category = mockup.querySelector("[data-category].active").dataset.category;
  const agent = mockup.querySelector("[data-agent].active").dataset.agent;
  let visible = 0;
  let favorites = 0;
  for (const card of cards) {
    const archived = card.hasAttribute("data-archived");
    const starred = !!card.querySelector('.m-card-star[aria-pressed="true"]');
    favorites += Number(starred);
    const matchesCategory = archived ? category === "archived" :
      category === "all" ||
      (category === "starred" && starred) ||
      ((category === "mine" || category === "unassigned") && !card.dataset.repo) ||
      category === card.dataset.repo;
    card.hidden =
      !matchesCategory ||
      (agent !== "all" && !card.dataset.agents?.split("|").includes(agent)) ||
      !card.textContent.toLowerCase().includes(query);
    visible += Number(!card.hidden);
  }
  favoriteCount.textContent = String(favorites);
  empty.hidden = visible > 0;
}

search.addEventListener("input", filterMockup);
mockup.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button === repoToggle) {
    repositories.hidden = !repositories.hidden;
    repoToggle.setAttribute("aria-expanded", String(!repositories.hidden));
    return;
  }
  if (button === viewToggle) {
    const list = grid.classList.toggle("m-card-list");
    viewToggle.children[0].classList.toggle("active", !list);
    viewToggle.children[1].classList.toggle("active", list);
    viewToggle.setAttribute("aria-label", list ? viewToggle.dataset.gridLabel : viewToggle.dataset.listLabel);
    grid.scrollTop = 0;
    return;
  }
  if (button.matches(".m-card-star")) {
    const next = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(next));
    button.classList.toggle("filled", next);
  } else {
    const group = ["category", "agent"].find((key) => key in button.dataset);
    if (!group) return;
    const previous = mockup.querySelector(`[data-${group}].active`);
    previous.classList.remove("active");
    previous.setAttribute("aria-pressed", "false");
    button.classList.add("active");
    button.setAttribute("aria-pressed", "true");
    grid.scrollTop = 0;
  }
  filterMockup();
});
