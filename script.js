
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
        branding: "bharvix_demo_branding"
    };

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

    // Safe URL Validation
    function safeUrl(value) {
        try {
            const url = new URL(value);
            if (url.protocol === "http:" || url.protocol === "https:") {
                return url.href;
            }
        } catch (error) {
            return "";
        }
        return "";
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

        backToTop.classList.toggle("show", window.scrollY > 400);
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

    const revealElements = $$(
        ".hero-content, .hero-visual, .section-heading, " +
        ".about-content, .about-visual, .service-card, " +
        ".contact-card, .managed-site-card"
    );

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).matches;

    if ("IntersectionObserver" in window && !reducedMotion) {
        const observer = new IntersectionObserver(
            entries => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add("visible");
                        observer.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.12 }
        );

        revealElements.forEach(element => {
            element.classList.add("reveal");
            observer.observe(element);
        });
    } else {
        revealElements.forEach(element => {
            element.classList.add("visible");
        });
    }

    // =====================================
    // 8. MANAGED WEBSITES FROM ADMIN
    // =====================================

    const managedWebsites = $("#managedWebsites");

    function createWebsiteCard(site) {
        const url = safeUrl(site.url || site.link || "");

        if (!url) return null;

        const card = document.createElement("article");
        card.className = "managed-site-card";

        const logo = document.createElement("div");
        logo.className = "managed-site-logo";

        if (site.logo || site.logoUrl || site.logoData) {
            const img = document.createElement("img");
            img.src = site.logo || site.logoUrl || site.logoData;
            img.alt = "";
            img.loading = "lazy";

            img.addEventListener("error", () => {
                img.remove();
                logo.textContent = "B";
            });

            logo.appendChild(img);
        } else {
            logo.textContent = (site.name || "B").charAt(0).toUpperCase();
        }

        const content = document.createElement("div");
        content.className = "managed-site-content";

        const title = document.createElement("h3");
        title.textContent = site.name || site.title || "BHARVIX Website";

        const description = document.createElement("p");
        description.textContent =
            site.description || "Explore our digital platform.";

        const category = document.createElement("span");
        category.className = "managed-site-category";
        category.textContent = site.category || "Digital Service";

        const link = document.createElement("a");
        link.className = "managed-site-link";
        link.href = url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Visit Website →";

        content.append(title, description, category, link);
        card.append(logo, content);

        return card;
    }

    function renderManagedWebsites() {
        if (!managedWebsites) return;

        managedWebsites.replaceChildren();

        const sites = readStorage(STORAGE.sites, []);

        if (!Array.isArray(sites)) return;

        const activeSites = sites.filter(site => {
            if (!site || typeof site !== "object") return false;

            const status = String(site.status || "active").toLowerCase();

            return ![
                "inactive",
                "disabled",
                "hidden",
                "draft"
            ].includes(status);
        });

        activeSites.forEach(site => {
            const card = createWebsiteCard(site);

            if (card) {
                managedWebsites.appendChild(card);
            }
        });
    }

    renderManagedWebsites();

    // =====================================
    // 9. HOMEPAGE BRANDING FROM ADMIN
    // =====================================

    function applyBranding() {
        const branding = readStorage(STORAGE.branding, {});

        if (!branding || typeof branding !== "object") return;

        const brandName =
            branding.brandName ||
            branding.name ||
            branding.websiteName;

        const heading =
            branding.heading ||
            branding.mainHeading ||
            branding.heroHeading;

        const description =
            branding.description ||
            branding.heroDescription;

        if (brandName) {
            const brandElements = $$(".brand-name, .site-brand-name");

            brandElements.forEach(element => {
                element.textContent = brandName;
            });
        }

        if (heading) {
            const heroHeading = $(".hero-content h1");

            if (heroHeading) {
                heroHeading.textContent = heading;
            }
        }

        if (description) {
            const heroDescription = $(".hero-content .hero-description");

            if (heroDescription) {
                heroDescription.textContent = description;
            }
        }

        const logoUrl = safeUrl(
            branding.logo || branding.logoUrl || ""
        );

        if (logoUrl) {
            $$(".brand-logo img, .site-logo img").forEach(img => {
                img.src = logoUrl;
            });
        }
    }

    applyBranding();

    // =====================================
    // 10. MAINTENANCE MODE
    // =====================================

    function applyMaintenanceMode() {
        const settings = readStorage(STORAGE.settings, {});

        if (!settings || typeof settings !== "object") return;

        const enabled = Boolean(
            settings.enabled ||
            settings.maintenanceMode ||
            settings.maintenance ||
            String(settings.status || "").toLowerCase() === "maintenance"
        );

        if (!enabled) return;

        const overlay = document.createElement("div");
        overlay.className = "maintenance-overlay";

        const panel = document.createElement("div");
        panel.className = "maintenance-panel";

        const icon = document.createElement("div");
        icon.className = "maintenance-icon";
        icon.textContent = "⚙";

        const heading = document.createElement("h2");
        heading.textContent = "We'll Be Back Soon!";

        const message = document.createElement("p");
        message.textContent =
            settings.message ||
            "BHARVIX is currently undergoing scheduled maintenance. Please visit again soon.";

        const note = document.createElement("small");
        note.textContent = "BHARVIX MASTER PORTAL";

        panel.append(icon, heading, message, note);
        overlay.appendChild(panel);
        document.body.appendChild(overlay);
    }

    applyMaintenanceMode();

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
    });

    console.log("BHARVIX Master Portal initialized successfully.");

});
