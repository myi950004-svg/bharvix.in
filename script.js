
/* =========================================
   BHARVIX MASTER PORTAL
   Main JavaScript
   ========================================= */

"use strict";

document.addEventListener("DOMContentLoaded", () => {

    const $ = (selector, parent = document) =>
        parent.querySelector(selector);

    const $$ = (selector, parent = document) =>
        [...parent.querySelectorAll(selector)];

    const STORAGE = {
        settings: "bharvix_demo_settings",
        sites: "bharvix_demo_sites",
        branding: "bharvix_demo_branding",
        theme: "bharvix_theme"
    };

    const RASTER_DATA_URI_RE =
        /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

    // Safe Local Storage Reader
    function readStorage(key, fallback) {
        try {
            const value = localStorage.getItem(key);
            return value ? JSON.parse(value) : fallback;
        } catch (error) {
            console.warn("Storage read error:", key, error);
            return fallback;
        }
    }

    // Safe Clickable URL Validation (http/https only)
    function safeUrl(value) {
        if (typeof value !== "string") return "";
        try {
            const url = new URL(value.trim());
            if (url.protocol === "http:" || url.protocol === "https:") {
                return url.href;
            }
        } catch (error) {
            return "";
        }
        return "";
    }

    // Configured custom backend URL (empty string = same-origin)
    function getApiBaseUrl() {
        const raw = window.BHARVIX_CONFIG && typeof window.BHARVIX_CONFIG.API_BASE_URL === "string"
            ? window.BHARVIX_CONFIG.API_BASE_URL.trim()
            : "";
        if (!raw) return "";
        try {
            const parsed = new URL(raw);
            const isLocalHttp = parsed.protocol === "http:" &&
                (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
            if (parsed.protocol === "https:" || isLocalHttp) {
                return parsed.origin;
            }
        } catch (error) {
            return "";
        }
        return "";
    }

    function resolveApiUrl(path) {
        const base = getApiBaseUrl();
        return base ? `${base}${path}` : path;
    }

    // Safe Image Source Validation (internal uploaded path, http/https, or base64 raster data URI)
    function safeImageSrc(value) {
        if (typeof value !== "string") return "";
        const trimmed = value.trim();
        if (!trimmed) return "";
        if (/^\/api\/uploads\/[a-f0-9-]{36}\.(png|jpg|webp|gif)$/i.test(trimmed)) {
            return resolveApiUrl(trimmed);
        }
        if (RASTER_DATA_URI_RE.test(trimmed)) {
            return trimmed;
        }
        return safeUrl(trimmed);
    }

    // Safe URL Hostname Extractor (for search matching)
    function getHostname(value) {
        const valid = safeUrl(value);
        if (!valid) return "";
        try {
            return new URL(valid).hostname.replace(/^www\./i, "");
        } catch (error) {
            return "";
        }
    }

    // =====================================
    // 0. DARK / LIGHT THEME TOGGLE
    // =====================================

    const themeToggle = $("#themeToggle");
    const themeColorMeta = $("meta[name='theme-color']");
    const systemThemeQuery = window.matchMedia
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;

    function getSavedTheme() {
        try {
            const value = localStorage.getItem(STORAGE.theme);
            return value === "dark" || value === "light" ? value : null;
        } catch (error) {
            return null;
        }
    }

    function applyTheme(theme, persist = false) {
        const resolved = theme === "dark" ? "dark" : "light";
        document.documentElement.setAttribute("data-theme", resolved);

        if (themeToggle) {
            const isDark = resolved === "dark";
            themeToggle.setAttribute("aria-pressed", String(isDark));
            themeToggle.setAttribute(
                "aria-label",
                isDark ? "Switch to light mode" : "Switch to dark mode"
            );
            themeToggle.title = isDark
                ? "Switch to light mode"
                : "Switch to dark mode";
        }

        if (themeColorMeta) {
            themeColorMeta.setAttribute(
                "content",
                resolved === "dark" ? "#081221" : "#071a35"
            );
        }

        if (persist) {
            try {
                localStorage.setItem(STORAGE.theme, resolved);
            } catch (error) {
                console.warn("Theme save error:", error);
            }
        }
    }

    const initialTheme =
        getSavedTheme() ||
        (systemThemeQuery && systemThemeQuery.matches ? "dark" : "light");

    applyTheme(initialTheme, false);

    if (themeToggle) {
        themeToggle.addEventListener("click", () => {
            const current =
                document.documentElement.getAttribute("data-theme") === "dark"
                    ? "dark"
                    : "light";
            applyTheme(current === "dark" ? "light" : "dark", true);
        });
    }

    if (systemThemeQuery && typeof systemThemeQuery.addEventListener === "function") {
        systemThemeQuery.addEventListener("change", event => {
            if (!getSavedTheme()) {
                applyTheme(event.matches ? "dark" : "light", false);
            }
        });
    }

    // =====================================
    // 1. CURRENT YEAR
    // =====================================

    const yearElement = $("#currentYear");

    if (yearElement) {
        yearElement.textContent = new Date().getFullYear();
    }

    // =====================================
    // 2. LIVE CLOCK
    // =====================================

    const liveClock = $("#liveClock");

    function updateClock() {
        if (!liveClock) return;

        const now = new Date();

        liveClock.textContent = now.toLocaleString("en-IN", {
            weekday: "long",
            day: "2-digit",
            month: "long",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit"
        });
    }

    updateClock();
    setInterval(updateClock, 1000);

    // =====================================
    // 3. MOBILE NAVIGATION
    // =====================================

    const menuToggle = $("#menuToggle");
    const mainNav = $("#mainNav");

    function closeMenu() {
        if (!menuToggle || !mainNav) return;

        mainNav.classList.remove("open");
        menuToggle.classList.remove("active");
        menuToggle.setAttribute("aria-expanded", "false");
    }

    if (menuToggle && mainNav) {
        menuToggle.addEventListener("click", () => {
            const isOpen = mainNav.classList.toggle("open");

            menuToggle.classList.toggle("active", isOpen);
            menuToggle.setAttribute("aria-expanded", String(isOpen));
        });

        $$("a", mainNav).forEach(link => {
            link.addEventListener("click", closeMenu);
        });

        document.addEventListener("click", event => {
            if (
                !mainNav.contains(event.target) &&
                !menuToggle.contains(event.target)
            ) {
                closeMenu();
            }
        });
    }

    // =====================================
    // 4. SCROLL PROGRESS
    // =====================================

    const scrollProgress = $("#scrollProgress");

    function updateScrollProgress() {
        const scrollTop =
            window.scrollY || document.documentElement.scrollTop;

        const scrollHeight =
            document.documentElement.scrollHeight - window.innerHeight;

        const progress = scrollHeight > 0
            ? (scrollTop / scrollHeight) * 100
            : 0;

        if (scrollProgress) {
            scrollProgress.style.width = `${progress}%`;
        }
    }

    // =====================================
    // 5. BACK TO TOP
    // =====================================

    const backToTop = $("#backToTop");

    function updateBackToTop() {
        if (!backToTop) return;

        backToTop.classList.toggle("visible", window.scrollY > 400);
    }

    if (backToTop) {
        backToTop.addEventListener("click", () => {
            window.scrollTo({
                top: 0,
                behavior: "smooth"
            });
        });
    }

    // =====================================
    // 6. ACTIVE NAVIGATION
    // =====================================

    const navLinks = $$("#mainNav a[href^='#']");

    function updateActiveNavigation() {
        let currentSection = "";

        $$("section[id]").forEach(section => {
            const sectionTop = section.offsetTop - 160;

            if (window.scrollY >= sectionTop) {
                currentSection = section.id;
            }
        });

        navLinks.forEach(link => {
            const isActive =
                link.getAttribute("href") === `#${currentSection}`;

            link.classList.toggle("active", isActive);
        });
    }

    // =====================================
    // 7. REVEAL ANIMATIONS
    // =====================================

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).matches;

    let revealObserver = null;

    if ("IntersectionObserver" in window && !reducedMotion) {
        revealObserver = new IntersectionObserver(
            entries => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add("visible");
                        revealObserver.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.1 }
        );
    }

    function observeReveal(elements) {
        elements.forEach(element => {
            if (!element) return;
            if (revealObserver) {
                element.classList.add("reveal");
                revealObserver.observe(element);
            } else {
                element.classList.add("visible");
            }
        });
    }

    observeReveal($$(
        ".hero-content, .hero-visual, .section-heading, " +
        ".about-main, .about-side, .info-card, .service-card, " +
        ".website-card, .contact-panel, .advocate-card"
    ));

    // =====================================
    // 8. WEBSITE DIRECTORY, SEARCH & FILTERS
    // =====================================

    const managedWebsites = $("#managedWebsites");
    const officialWebsiteCard = $("#officialWebsiteCard");
    const websiteSearch = $("#websiteSearch");
    const clearSearchBtn = $("#clearSearchBtn");
    const categoryFilters = $("#categoryFilters");
    const resultsCount = $("#resultsCount");
    const websitesEmptyState = $("#websitesEmptyState");
    const resetFiltersBtn = $("#resetFiltersBtn");

    let activeCategory = "all";
    let searchQuery = "";
    let serverPortalData = null;

    function getOfficialSiteMeta() {
        if (!officialWebsiteCard) return null;
        return {
            name: officialWebsiteCard.dataset.siteName || "BHARVIX Digital Portal",
            category: officialWebsiteCard.dataset.siteCategory || "Official",
            description: officialWebsiteCard.dataset.siteDescription || "",
            url: officialWebsiteCard.dataset.siteUrl || "https://bharvix.in/",
            tags: ["master portal", "official", "bharvix"]
        };
    }

    function getActiveManagedSites() {
        const sites = serverPortalData && Array.isArray(serverPortalData.websites)
            ? serverPortalData.websites
            : readStorage(STORAGE.sites, []);
        if (!Array.isArray(sites)) return [];

        return sites.filter(site => {
            if (!site || typeof site !== "object") return false;
            if (site.visible === false) return false;
            const status = String(site.status || "active").toLowerCase();
            if (["inactive", "disabled", "hidden", "draft"].includes(status)) {
                return false;
            }
            if (status === "active") {
                return Boolean(safeUrl(site.url || site.link || ""));
            }
            return true;
        });
    }

    function normalizeCategory(value) {
        const clean = String(value || "").trim();
        return clean || "Digital Service";
    }

    function buildSearchText(item) {
        const tags = Array.isArray(item.tags) ? item.tags.join(" ") : String(item.tags || "");
        const hostname = getHostname(item.url || item.link || "");
        return [
            item.name || item.title || "",
            item.description || "",
            item.category || "",
            tags,
            hostname
        ].join(" ").toLowerCase();
    }

    function matchesFilters(item) {
        const itemCategory = normalizeCategory(item.category).toLowerCase();
        if (activeCategory !== "all" && itemCategory !== activeCategory.toLowerCase()) {
            return false;
        }

        const trimmedQuery = searchQuery.trim().toLowerCase();
        if (!trimmedQuery) return true;

        const haystack = buildSearchText(item);
        const tokens = trimmedQuery.split(/\s+/).filter(Boolean);
        return tokens.every(token => haystack.includes(token));
    }

    function renderCategoryButtons(managedSites) {
        if (!categoryFilters) return;

        const seen = new Map();
        const officialMeta = getOfficialSiteMeta();
        if (officialMeta) {
            seen.set(officialMeta.category.toLowerCase(), officialMeta.category);
        }

        managedSites.forEach(site => {
            const label = normalizeCategory(site.category);
            const key = label.toLowerCase();
            if (!seen.has(key)) {
                seen.set(key, label);
            }
        });

        if (activeCategory !== "all" && !seen.has(activeCategory.toLowerCase())) {
            activeCategory = "all";
        }

        categoryFilters.replaceChildren();

        const entries = [["all", "All"], ...Array.from(seen.entries())];
        entries.forEach(([key, label]) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "filter-tab";
            button.dataset.category = key;
            button.setAttribute("role", "tab");
            button.textContent = label;

            const isSelected = activeCategory.toLowerCase() === key;
            button.classList.toggle("active", isSelected);
            button.setAttribute("aria-selected", String(isSelected));

            button.addEventListener("click", () => {
                activeCategory = key;
                renderManagedWebsites();
            });

            categoryFilters.appendChild(button);
        });
    }

    function createWebsiteCard(site) {
        const status = String(site.status || "active").toLowerCase();
        const url = safeUrl(site.url || site.link || "");
        if (status === "active" && !url) return null;

        const siteName = String(site.name || site.title || "BHARVIX Website").trim();
        const siteCategory = normalizeCategory(site.category);
        const siteDescription = String(site.description || "Explore our digital platform.").trim();
        const initial = siteName.charAt(0).toUpperCase() || "B";

        const statusLabel =
            status === "coming_soon" ? "Coming Soon" :
            status === "maintenance" ? "Under Maintenance" : "";

        const card = document.createElement("article");
        card.className = "managed-site-card";

        const logo = document.createElement("div");
        logo.className = "managed-site-logo";

        const imgSrc = safeImageSrc(site.logo || site.logoUrl || site.logoData || "");
        if (imgSrc) {
            const img = document.createElement("img");
            img.src = imgSrc;
            img.alt = `${siteName} logo`;
            img.loading = "lazy";
            img.referrerPolicy = "no-referrer";

            img.addEventListener("error", () => {
                img.remove();
                logo.textContent = initial;
            });

            logo.appendChild(img);
        } else {
            logo.textContent = initial;
        }

        const content = document.createElement("div");
        content.className = "managed-site-content";

        const category = document.createElement("span");
        category.className = "managed-site-category";
        category.textContent = statusLabel ? `${siteCategory} · ${statusLabel}` : siteCategory;

        const title = document.createElement("h3");
        title.textContent = siteName;

        const description = document.createElement("p");
        description.textContent = siteDescription;

        let actionNode = null;
        if (status === "active" && url) {
            actionNode = document.createElement("a");
            actionNode.className = "managed-site-link";
            actionNode.href = url;
            actionNode.target = "_blank";
            actionNode.rel = "noopener noreferrer";
            actionNode.textContent = "Visit Website ↗";
        } else {
            actionNode = document.createElement("span");
            actionNode.className = "managed-site-status-note";
            actionNode.textContent =
                status === "coming_soon" ? "Launching Soon" : "Temporarily Unavailable";
        }

        content.append(category, title, description, actionNode);
        card.append(logo, content);

        return card;
    }

    function updateResultsCount(visibleCount, totalCount) {
        if (!resultsCount) return;
        const unit = visibleCount === 1 ? "platform" : "platforms";
        if (visibleCount === totalCount && !searchQuery.trim() && activeCategory === "all") {
            resultsCount.textContent = `Showing ${visibleCount} ${unit}`;
        } else {
            resultsCount.textContent = `Showing ${visibleCount} of ${totalCount} ${unit}`;
        }
    }

    function renderManagedWebsites() {
        const managedSites = getActiveManagedSites();
        renderCategoryButtons(managedSites);

        const officialMeta = getOfficialSiteMeta();
        const totalCount = managedSites.length + (officialMeta ? 1 : 0);
        let visibleCount = 0;

        if (officialWebsiteCard && officialMeta) {
            const showOfficial = matchesFilters(officialMeta);
            officialWebsiteCard.hidden = !showOfficial;
            if (showOfficial) {
                visibleCount += 1;
            }
        }

        if (managedWebsites) {
            managedWebsites.replaceChildren();
            const filteredSites = managedSites.filter(matchesFilters);
            const newCards = [];

            filteredSites.forEach(site => {
                const card = createWebsiteCard(site);
                if (card) {
                    managedWebsites.appendChild(card);
                    newCards.push(card);
                    visibleCount += 1;
                }
            });

            if (newCards.length > 0) {
                observeReveal(newCards);
            }
        }

        if (clearSearchBtn) {
            clearSearchBtn.hidden = searchQuery.length === 0;
        }

        if (websitesEmptyState) {
            websitesEmptyState.hidden = visibleCount > 0;
        }

        updateResultsCount(visibleCount, totalCount);
    }

    if (websiteSearch) {
        websiteSearch.addEventListener("input", event => {
            searchQuery = event.target.value || "";
            renderManagedWebsites();
        });

        websiteSearch.addEventListener("keydown", event => {
            if (event.key === "Escape" && searchQuery) {
                searchQuery = "";
                websiteSearch.value = "";
                renderManagedWebsites();
            }
        });
    }

    if (clearSearchBtn) {
        clearSearchBtn.addEventListener("click", () => {
            searchQuery = "";
            if (websiteSearch) {
                websiteSearch.value = "";
                websiteSearch.focus();
            }
            renderManagedWebsites();
        });
    }

    if (resetFiltersBtn) {
        resetFiltersBtn.addEventListener("click", () => {
            searchQuery = "";
            activeCategory = "all";
            if (websiteSearch) {
                websiteSearch.value = "";
            }
            renderManagedWebsites();
        });
    }

    renderManagedWebsites();

    // =====================================
    // 9. HOMEPAGE BRANDING FROM ADMIN
    // =====================================

    function applyBranding(override) {
        const branding = override && typeof override === "object"
            ? override
            : readStorage(STORAGE.branding, {});
        if (!branding || typeof branding !== "object") return;

        const brandName =
            branding.brandName ||
            branding.name ||
            branding.websiteName;

        const heroTagText = branding.heroTag || "";

        const heading =
            branding.heading ||
            branding.mainHeading ||
            branding.heroHeading;

        const headingAccent =
            branding.headingAccent ||
            branding.heroHeadingAccent ||
            "";

        const headingSuffix = branding.heroHeadingSuffix || "";

        const description =
            branding.description ||
            branding.heroDescription;

        const tagline = branding.tagline || "";

        if (brandName && typeof brandName === "string") {
            const cleanName = brandName.trim();
            if (cleanName) {
                $$(".brand-name, .site-brand-name, .footer-brand-text").forEach(element => {
                    element.textContent = cleanName;
                });
            }
        }

        if (heroTagText && typeof heroTagText === "string") {
            const heroTag = $(".hero-tag");
            if (heroTag) {
                const dot = document.createElement("span");
                dot.className = "status-dot";
                heroTag.replaceChildren(dot, document.createTextNode(" " + heroTagText.trim()));
            }
        }

        if (heading && typeof heading === "string") {
            const heroHeading = $(".hero-content h1");
            const cleanHeading = heading.trim();
            if (heroHeading && cleanHeading) {
                heroHeading.replaceChildren();
                heroHeading.appendChild(document.createTextNode(cleanHeading));
                if (typeof headingAccent === "string" && headingAccent.trim()) {
                    const accentSpan = document.createElement("span");
                    accentSpan.textContent = headingAccent.trim();
                    heroHeading.appendChild(document.createTextNode(" "));
                    heroHeading.appendChild(accentSpan);
                }
                if (typeof headingSuffix === "string" && headingSuffix.trim()) {
                    heroHeading.appendChild(document.createTextNode(" " + headingSuffix.trim()));
                }
            }
        }

        if (description && typeof description === "string") {
            const heroDescription = $(".hero-content .hero-description");
            const cleanDesc = description.trim();
            if (heroDescription && cleanDesc) {
                heroDescription.textContent = cleanDesc;
            }
        }

        if (tagline && typeof tagline === "string") {
            const heroNote = $(".hero-note");
            if (heroNote) {
                const check = document.createElement("span");
                check.textContent = "✓";
                heroNote.replaceChildren(check, document.createTextNode(" " + tagline.trim()));
            }
        }

        const logoSrc = safeImageSrc(
            branding.logo || branding.logoUrl || branding.logoData || ""
        );

        const fallbackInitial = (
            (brandName && String(brandName).trim().charAt(0)) ||
            "B"
        ).toUpperCase();

        $$(".brand-logo, .site-logo").forEach(container => {
            if (logoSrc) {
                const img = document.createElement("img");
                img.src = logoSrc;
                img.alt = brandName ? `${String(brandName).trim()} logo` : "BHARVIX logo";
                img.referrerPolicy = "no-referrer";

                img.addEventListener("error", () => {
                    container.textContent = fallbackInitial;
                });

                container.replaceChildren(img);
            } else if (override) {
                container.textContent = fallbackInitial;
            }
        });
    }

    function applyContact(contact) {
        if (!contact || typeof contact !== "object") return;
        const waDigits = String(contact.whatsappNumber || "").replace(/\D/g, "");
        const waUrl = waDigits ? `https://wa.me/${waDigits}` : "";

        if (waUrl) {
            ["#contactWhatsappCta", "#contactWhatsappLink", "#footerWhatsappLink"].forEach(sel => {
                const anchor = $(sel);
                if (anchor) anchor.href = waUrl;
            });
        }

        if (contact.whatsappDisplay) {
            const waText = $("#contactWhatsappText");
            if (waText) waText.textContent = String(contact.whatsappDisplay);
        }

        if (contact.email) {
            const mailHref = `mailto:${encodeURIComponent(String(contact.email).trim())}`.replace(/%40/g, "@");
            ["#contactEmailLink", "#footerEmailLink"].forEach(sel => {
                const anchor = $(sel);
                if (anchor) anchor.href = mailHref;
            });
            const emailText = $("#contactEmailText");
            if (emailText) emailText.textContent = String(contact.email).trim();
        }

        if (contact.instagramHandle) {
            const handle = String(contact.instagramHandle).trim().replace(/^@/, "");
            if (/^[A-Za-z0-9._-]+$/.test(handle)) {
                const igUrl = `https://instagram.com/${handle}`;
                ["#contactInstagramLink", "#footerInstagramLink"].forEach(sel => {
                    const anchor = $(sel);
                    if (anchor) anchor.href = igUrl;
                });
                const igText = $("#contactInstagramText");
                if (igText) igText.textContent = `@${handle}`;
            }
        }

        const advDigits = String(contact.advocateWhatsapp || "").replace(/\D/g, "");
        if (advDigits) {
            const advLink = $("#advocateWhatsappLink");
            if (advLink) advLink.href = `https://wa.me/${advDigits}`;
        }
        if (contact.advocateHeading) {
            const advHeading = $("#advocateHeading");
            if (advHeading) advHeading.textContent = String(contact.advocateHeading);
        }
        if (contact.advocateDescription) {
            const advDesc = $("#advocateDescription");
            if (advDesc) advDesc.textContent = String(contact.advocateDescription);
        }
    }

    applyBranding();

    // =====================================
    // 10. MAINTENANCE MODE
    // =====================================

    function applyMaintenanceMode(override) {
        const existingOverlay = $(".maintenance-overlay");
        const settings = override && typeof override === "object"
            ? override
            : readStorage(STORAGE.settings, {});
        if (!settings || typeof settings !== "object") return;

        const enabled = Boolean(
            settings.enabled ||
            settings.maintenanceMode ||
            settings.maintenance ||
            String(settings.status || "").toLowerCase() === "maintenance"
        );

        if (!enabled) {
            if (existingOverlay) existingOverlay.remove();
            document.body.classList.remove("maintenance-active");
            return;
        }

        if (existingOverlay) existingOverlay.remove();

        const overlay = document.createElement("div");
        overlay.className = "maintenance-overlay";
        overlay.setAttribute("role", "dialog");
        overlay.setAttribute("aria-modal", "true");
        overlay.setAttribute("aria-labelledby", "maintenanceTitle");

        const panel = document.createElement("div");
        panel.className = "maintenance-panel";

        const icon = document.createElement("div");
        icon.className = "maintenance-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = "⚙";

        const heading = document.createElement("h2");
        heading.id = "maintenanceTitle";
        heading.textContent = "We'll Be Back Soon!";

        const message = document.createElement("p");
        message.textContent =
            settings.message ||
            "BHARVIX is currently undergoing scheduled maintenance. Please visit again soon.";

        const note = document.createElement("small");
        note.textContent = "BHARVIX MASTER PORTAL";

        const adminAccessBtn = document.createElement("button");
        adminAccessBtn.type = "button";
        adminAccessBtn.className = "maintenance-admin-btn";
        adminAccessBtn.textContent = "Administrator Access";
        adminAccessBtn.addEventListener("click", () => {
            if (window.BHARVIXAdmin && typeof window.BHARVIXAdmin.open === "function") {
                window.BHARVIXAdmin.open();
            }
        });

        panel.append(icon, heading, message, note, document.createElement("br"), adminAccessBtn);
        overlay.appendChild(panel);
        document.body.classList.add("maintenance-active");
        document.body.appendChild(overlay);
    }

    applyMaintenanceMode();

    // =====================================
    // 10B. LIVE BACKEND HYDRATION (WITH STATIC FALLBACK)
    // =====================================

    async function hydrateFromServer() {
        try {
            const apiUrl = resolveApiUrl("/api/public/portal");
            const isCrossOrigin =
                new URL(apiUrl, window.location.origin).origin !== window.location.origin;
            const response = await fetch(apiUrl, {
                credentials: isCrossOrigin ? "include" : "same-origin",
                cache: "no-store",
            });
            const contentType = response.headers.get("content-type") || "";
            if (!response.ok || !contentType.includes("application/json")) {
                return; // Running on static host (e.g. GitHub Pages)
            }
            const data = await response.json();
            if (!data || typeof data !== "object") return;
            serverPortalData = data;
            if (data.branding) applyBranding(data.branding);
            if (data.contact) applyContact(data.contact);
            if (data.maintenance) applyMaintenanceMode(data.maintenance);
            renderManagedWebsites();
        } catch {
            // Silently fall back to static HTML/localStorage mode
        }
    }

    window.BHARVIXPortal = {
        refresh: hydrateFromServer,
    };

    hydrateFromServer();

    // =====================================
    // 11. SCROLL EVENTS
    // =====================================

    let scrollScheduled = false;

    window.addEventListener("scroll", () => {
        if (scrollScheduled) return;

        scrollScheduled = true;

        requestAnimationFrame(() => {
            updateScrollProgress();
            updateBackToTop();
            updateActiveNavigation();

            scrollScheduled = false;
        });
    }, { passive: true });

    updateScrollProgress();
    updateBackToTop();
    updateActiveNavigation();

    // =====================================
    // 12. STORAGE UPDATE SUPPORT
    // =====================================

    window.addEventListener("storage", event => {
        if (event.key === STORAGE.sites) {
            renderManagedWebsites();
        }

        if (event.key === STORAGE.branding) {
            applyBranding();
        }

        if (event.key === STORAGE.settings) {
            window.location.reload();
        }

        if (event.key === STORAGE.theme) {
            const nextTheme =
                event.newValue === "dark" || event.newValue === "light"
                    ? event.newValue
                    : (systemThemeQuery && systemThemeQuery.matches ? "dark" : "light");
            applyTheme(nextTheme, false);
        }
    });

    console.log("BHARVIX Master Portal initialized successfully.");

});
