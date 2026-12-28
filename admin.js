/* =========================================
   BHARVIX MASTER PORTAL
   Admin-Only Login & Dashboard Client
   Zero secrets stored in browser; server-side auth only
   ========================================= */

"use strict";

document.addEventListener("DOMContentLoaded", () => {
    const adminRoot = document.getElementById("adminRoot");
    const openAdminBtn = document.getElementById("openAdminBtn");
    const headerAdminBtn = document.getElementById("headerAdminBtn");

    if (!adminRoot) return;

    const state = {
        view: "closed", // closed | login | static-notice | dashboard
        activeTab: "overview",
        editingSiteId: null,
        session: null,
        data: null,
        sidebarOpen: false,
        confirmAction: null,
        pendingLogo: null, // used in website form
        pendingBrandLogo: null,
        showForgotHelp: false,
        errorMessage: "",
        successMessage: "",
        busy: false,
        expiryTimer: null,
    };

    const TAB_ITEMS = [
        { id: "overview", label: "Overview" },
        { id: "websites", label: "Website Management" },
        { id: "add-website", label: "Add / Edit Website" },
        { id: "categories", label: "Website Categories" },
        { id: "branding", label: "Homepage Branding" },
        { id: "maintenance", label: "Maintenance Mode" },
        { id: "contact", label: "Contact Details" },
        { id: "logs", label: "Activity Logs" },
        { id: "security", label: "Account & Security" },
    ];

    // =====================================
    // SAFE DOM & TOAST HELPERS
    // =====================================

    function el(tag, props, ...children) {
        const node = document.createElement(tag);
        if (props && typeof props === "object") {
            Object.entries(props).forEach(([key, value]) => {
                if (value === undefined || value === null || value === false) return;
                if (key === "className") {
                    node.className = String(value);
                } else if (key === "dataset" && typeof value === "object") {
                    Object.entries(value).forEach(([dk, dv]) => {
                        node.dataset[dk] = String(dv);
                    });
                } else if (key.startsWith("on") && typeof value === "function") {
                    node.addEventListener(key.slice(2).toLowerCase(), value);
                } else if (key === "value") {
                    node.value = String(value);
                } else if (key === "checked") {
                    node.checked = Boolean(value);
                } else if (key === "disabled") {
                    node.disabled = Boolean(value);
                } else if (key === "selected") {
                    node.selected = Boolean(value);
                } else {
                    node.setAttribute(key, String(value));
                }
            });
        }
        children.flat().forEach((child) => {
            if (child === undefined || child === null || child === false) return;
            if (child instanceof Node) {
                node.appendChild(child);
            } else {
                node.appendChild(document.createTextNode(String(child)));
            }
        });
        return node;
    }

    let toastTimer = null;
    function showToast(message, type = "info") {
        const existing = document.querySelector(".admin-toast");
        if (existing) existing.remove();
        if (toastTimer) clearTimeout(toastTimer);

        const toast = el("div", {
            className: `admin-toast ${type}`,
            role: "status",
            "aria-live": "polite",
        }, message);

        document.body.appendChild(toast);
        toastTimer = setTimeout(() => {
            toast.remove();
        }, 3800);
    }

    function formatTimestamp(iso) {
        if (!iso) return "—";
        try {
            return new Date(iso).toLocaleString("en-IN", {
                day: "2-digit",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
            });
        } catch {
            return String(iso);
        }
    }

    function formatRemaining(expiresAt) {
        if (!expiresAt) return "";
        const diff = Math.max(0, expiresAt - Date.now());
        const mins = Math.ceil(diff / 60000);
        if (mins <= 0) return "Session expiring";
        if (mins < 60) return `Session: ${mins}m left`;
        const hrs = Math.floor(mins / 60);
        const rem = mins % 60;
        return `Session: ${hrs}h ${rem}m left`;
    }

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
        } catch {
            return "";
        }
        return "";
    }

    function resolveApiUrl(path) {
        const base = getApiBaseUrl();
        return base ? `${base}${path}` : path;
    }

    function resolveCredentials(targetUrl) {
        try {
            return new URL(targetUrl, window.location.origin).origin !== window.location.origin
                ? "include"
                : "same-origin";
        } catch {
            return "same-origin";
        }
    }

    function safeDisplayImg(value) {
        if (typeof value !== "string") return "";
        const trimmed = value.trim();
        if (/^\/api\/uploads\/[a-f0-9-]{36}\.(png|jpg|webp|gif)$/i.test(trimmed)) {
            return resolveApiUrl(trimmed);
        }
        try {
            const parsed = new URL(trimmed);
            if (parsed.protocol === "http:" || parsed.protocol === "https:") {
                return parsed.href;
            }
        } catch {
            return "";
        }
        return "";
    }

    // =====================================
    // SECURE API CLIENT
    // =====================================

    async function apiRequest(url, options = {}) {
        const targetUrl = resolveApiUrl(url);
        const headers = {
            "X-Requested-With": "BHARVIX-Admin",
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...(options.headers || {}),
        };

        const response = await fetch(targetUrl, {
            method: options.method || "GET",
            credentials: resolveCredentials(targetUrl),
            headers,
            body: options.body ? JSON.stringify(options.body) : undefined,
        });

        const contentType = response.headers.get("content-type") || "";
        if (!contentType.includes("application/json")) {
            const error = new Error("BACKEND_UNAVAILABLE");
            error.status = response.status;
            error.isBackendUnavailable = true;
            throw error;
        }

        const payload = await response.json();
        if (!response.ok) {
            const error = new Error(payload.error || "Request failed.");
            error.status = response.status;
            error.payload = payload;
            throw error;
        }

        return payload;
    }

    async function refreshPublicPortal() {
        if (window.BHARVIXPortal && typeof window.BHARVIXPortal.refresh === "function") {
            await window.BHARVIXPortal.refresh();
        }
    }

    async function uploadLogoFile(file) {
        if (!file) return "";
        const allowed = ["image/png", "image/jpeg", "image/webp", "image/gif"];
        if (!allowed.includes(file.type)) {
            throw new Error("Please select a PNG, JPG, WEBP, or GIF image.");
        }
        if (file.size > 1024 * 1024) {
            throw new Error("Logo file size must be 1 MB or smaller.");
        }

        const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.onerror = () => reject(new Error("Could not read image file."));
            reader.readAsDataURL(file);
        });

        const res = await apiRequest("/api/admin/upload-logo", {
            method: "POST",
            body: { dataUrl },
        });
        return res.logoUrl;
    }

    // =====================================
    // SESSION & OPEN/CLOSE FLOW
    // =====================================

    function startExpiryWatcher() {
        stopExpiryWatcher();
        state.expiryTimer = setInterval(() => {
            if (state.view !== "dashboard" || !state.session?.expiresAt) return;
            const metaEl = adminRoot.querySelector(".admin-session-meta");
            if (state.session.expiresAt <= Date.now()) {
                stopExpiryWatcher();
                state.session = null;
                state.data = null;
                state.view = "login";
                state.errorMessage = "Your admin session has expired. Please sign in again.";
                render();
                return;
            }
            if (metaEl) {
                metaEl.textContent = formatRemaining(state.session.expiresAt);
            }
        }, 15000);
    }

    function stopExpiryWatcher() {
        if (state.expiryTimer) {
            clearInterval(state.expiryTimer);
            state.expiryTimer = null;
        }
    }

    async function openAdminPortal() {
        state.errorMessage = "";
        state.successMessage = "";
        state.showForgotHelp = false;
        document.body.classList.add("admin-open");

        try {
            const session = await apiRequest("/api/auth/session");
            if (session.authenticated) {
                state.session = session;
                await loadDashboardData();
                state.view = "dashboard";
                startExpiryWatcher();
            } else {
                state.session = null;
                state.view = "login";
            }
        } catch (err) {
            if (err.isBackendUnavailable || err.name === "TypeError") {
                state.view = "static-notice";
            } else {
                state.view = "login";
                state.errorMessage = err.message || "Admin Login service is currently unavailable. Please connect the BHARVIX backend server.";
            }
        }

        render();
    }

    function closeAdminPortal() {
        stopExpiryWatcher();
        state.view = "closed";
        state.sidebarOpen = false;
        state.confirmAction = null;
        state.showForgotHelp = false;
        state.errorMessage = "";
        state.successMessage = "";
        document.body.classList.remove("admin-open");
        render();
    }

    async function loadDashboardData() {
        try {
            const data = await apiRequest("/api/admin/data");
            state.data = data;
            if (data.admin?.sessionExpiresAt && state.session) {
                state.session.expiresAt = data.admin.sessionExpiresAt;
                state.session.loginId = data.admin.loginId;
            }
        } catch (err) {
            if (err.status === 401) {
                stopExpiryWatcher();
                state.session = null;
                state.data = null;
                state.view = "login";
                state.errorMessage = "Session expired. Please log in again.";
                render();
                return;
            }
            throw err;
        }
    }

    async function handleLogout() {
        try {
            await apiRequest("/api/auth/logout", { method: "POST" });
        } catch {
            // Even if network fails, close local dashboard state safely
        }
        stopExpiryWatcher();
        state.session = null;
        state.data = null;
        state.editingSiteId = null;
        state.activeTab = "overview";
        closeAdminPortal();
        await refreshPublicPortal();
        showToast("Signed out of Admin Dashboard.", "info");
    }

    // Expose opener so maintenance overlay admin link can open it cleanly
    window.BHARVIXAdmin = {
        open: openAdminPortal,
    };

    if (openAdminBtn) {
        openAdminBtn.addEventListener("click", openAdminPortal);
    }

    if (headerAdminBtn) {
        headerAdminBtn.addEventListener("click", openAdminPortal);
    }

    // Support direct #admin or ?admin=1 links to open Admin Login modal
    if (window.location.hash === "#admin" || new URLSearchParams(window.location.search).get("admin") === "1") {
        openAdminPortal();
    }

    window.addEventListener("hashchange", () => {
        if (window.location.hash === "#admin") {
            openAdminPortal();
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            if (state.confirmAction) {
                state.confirmAction = null;
                render();
            } else if (state.view === "login" || state.view === "static-notice") {
                closeAdminPortal();
            }
        }
    });

    // =====================================
    // PASSWORD FIELD BUILDER
    // =====================================

    function createPasswordField(id, label, placeholder, autocomplete, hint) {
        const input = el("input", {
            type: "password",
            id,
            name: id,
            className: "admin-input",
            placeholder,
            autocomplete,
            required: true,
        });

        const toggleBtn = el("button", {
            type: "button",
            className: "password-toggle",
            "aria-label": `Show ${label}`,
            onClick: () => {
                const isHidden = input.type === "password";
                input.type = isHidden ? "text" : "password";
                toggleBtn.textContent = isHidden ? "Hide" : "Show";
                toggleBtn.setAttribute("aria-label", `${isHidden ? "Hide" : "Show"} ${label}`);
            },
        }, "Show");

        return {
            field: el("div", { className: "admin-field" },
                el("label", { for: id }, label),
                el("div", { className: "password-wrap" }, input, toggleBtn),
                hint ? el("small", null, hint) : null
            ),
            input,
        };
    }

    // =====================================
    // RENDER: LOGIN & BACKEND UNAVAILABLE
    // =====================================

    function renderModalHeader(title, subtitle) {
        return [
            el("button", {
                type: "button",
                className: "admin-close-btn",
                "aria-label": "Close admin dialog",
                onClick: closeAdminPortal,
            }, "×"),
            el("div", { className: "admin-login-brand" },
                el("div", { className: "admin-login-badge" }, "B"),
                el("span", null, "BHARVIX ADMIN")
            ),
            el("h2", { id: "adminDialogTitle" }, title),
            el("p", { className: "admin-login-subtitle" }, subtitle),
        ];
    }

    function renderStaticNotice() {
        return el("div", {
            className: "admin-backdrop",
            onClick: (e) => {
                if (e.target === e.currentTarget) closeAdminPortal();
            },
        },
            el("div", {
                className: "admin-login-dialog",
                role: "dialog",
                "aria-modal": "true",
                "aria-labelledby": "adminDialogTitle",
            },
                ...renderModalHeader(
                    "Admin Login Unavailable",
                    "BHARVIX backend authentication service is not connected."
                ),
                el("div", { className: "admin-notice admin-notice-error", role: "alert" },
                    "Admin Login service is currently unavailable. Please connect the BHARVIX backend server."
                ),
                el("p", { className: "admin-login-subtitle" },
                    "Static hosting (such as Cloudflare Pages or GitHub Pages) cannot verify passwords or manage HttpOnly sessions directly. Deploy server.js on a Node.js host with HTTPS, set API_BASE_URL in config.js, and add your frontend domain to ALLOWED_ORIGINS on the server."
                ),
                el("button", {
                    type: "button",
                    className: "admin-btn admin-btn-primary admin-btn-full",
                    onClick: closeAdminPortal,
                }, "Return to Portal")
            )
        );
    }

    function renderLoginModal() {
        const loginInput = el("input", {
            type: "text",
            id: "adminLoginId",
            className: "admin-input",
            placeholder: "Enter Admin Login ID",
            autocomplete: "username",
            required: true,
        });

        const pwObj = createPasswordField(
            "adminPassword",
            "Password",
            "Enter your password",
            "current-password"
        );

        const submitBtn = el("button", {
            type: "submit",
            className: "admin-btn admin-btn-primary admin-btn-full",
        }, "Login");

        const forgotBtn = el("button", {
            type: "button",
            className: "footer-admin-link",
            style: "margin-top:4px;font-size:12px;color:var(--blue);align-self:flex-start;",
            onClick: () => {
                state.showForgotHelp = !state.showForgotHelp;
                render();
            },
        }, state.showForgotHelp ? "Hide recovery instructions" : "Forgot Password?");

        const form = el("form", {
            className: "admin-form",
            onSubmit: async (e) => {
                e.preventDefault();
                state.errorMessage = "";
                submitBtn.disabled = true;
                submitBtn.textContent = "Verifying...";
                try {
                    const res = await apiRequest("/api/auth/login", {
                        method: "POST",
                        body: {
                            loginId: loginInput.value.trim(),
                            password: pwObj.input.value,
                        },
                    });
                    state.session = res;
                    await loadDashboardData();
                    state.view = "dashboard";
                    startExpiryWatcher();
                    showToast("Welcome back to BHARVIX Admin.", "success");
                    render();
                } catch (err) {
                    if (err.isBackendUnavailable || err.name === "TypeError") {
                        state.view = "static-notice";
                    } else {
                        state.errorMessage = err.message || "Invalid Login ID or Password.";
                    }
                    render();
                }
            },
        },
            el("div", { className: "admin-field" },
                el("label", { for: "adminLoginId" }, "Login ID"),
                loginInput
            ),
            pwObj.field,
            submitBtn,
            forgotBtn,
            state.showForgotHelp
                ? el("div", { className: "admin-notice admin-notice-info", style: "margin-bottom:0;" },
                    "For security, password resets cannot be performed from the public browser. To recover access, update your server's ADMIN_LOGIN_ID / ADMIN_INITIAL_PASSWORD environment variables and reset the admin entry in data/portal-store.json, then restart the server."
                )
                : null
        );

        return el("div", {
            className: "admin-backdrop",
            onClick: (e) => {
                if (e.target === e.currentTarget) closeAdminPortal();
            },
        },
            el("div", {
                className: "admin-login-dialog",
                role: "dialog",
                "aria-modal": "true",
                "aria-labelledby": "adminDialogTitle",
            },
                ...renderModalHeader(
                    "Administrator Login",
                    "Sign in with your authorized BHARVIX administrator credentials."
                ),
                state.errorMessage
                    ? el("div", { className: "admin-notice admin-notice-error", role: "alert" }, state.errorMessage)
                    : null,
                form
            )
        );
    }

    // =====================================
    // CONFIRMATION MODAL (NO window.confirm)
    // =====================================

    function renderConfirmModal() {
        if (!state.confirmAction) return null;
        const { title, message, confirmLabel, onConfirm } = state.confirmAction;

        return el("div", {
            className: "admin-backdrop",
            style: "z-index:11800;",
            onClick: (e) => {
                if (e.target === e.currentTarget) {
                    state.confirmAction = null;
                    render();
                }
            },
        },
            el("div", {
                className: "admin-login-dialog",
                role: "alertdialog",
                "aria-modal": "true",
            },
                el("h2", null, title),
                el("p", { className: "admin-login-subtitle" }, message),
                el("div", { className: "admin-row-actions", style: "justify-content:flex-end;" },
                    el("button", {
                        type: "button",
                        className: "admin-btn admin-btn-secondary",
                        onClick: () => {
                            state.confirmAction = null;
                            render();
                        },
                    }, "Cancel"),
                    el("button", {
                        type: "button",
                        className: "admin-btn admin-btn-danger",
                        onClick: async () => {
                            const fn = onConfirm;
                            state.confirmAction = null;
                            await fn();
                        },
                    }, confirmLabel || "Confirm")
                )
            )
        );
    }

    // =====================================
    // DASHBOARD SECTION RENDERERS
    // =====================================

    function renderOverviewTab() {
        const stats = state.data.stats;
        const recentLogs = (state.data.logs || []).slice(0, 6);

        return [
            el("div", { className: "admin-stats-grid" },
                el("div", { className: "admin-stat-card" },
                    el("small", null, "Total Platforms"),
                    el("strong", null, String(stats.totalWebsites))
                ),
                el("div", { className: "admin-stat-card" },
                    el("small", null, "Active (Live)"),
                    el("strong", null, String(stats.activeWebsites))
                ),
                el("div", { className: "admin-stat-card" },
                    el("small", null, "Coming Soon"),
                    el("strong", null, String(stats.comingSoonWebsites || 0))
                ),
                el("div", { className: "admin-stat-card" },
                    el("small", null, "Hidden / Inactive"),
                    el("strong", null, String(stats.hiddenWebsites))
                ),
                el("div", { className: "admin-stat-card" },
                    el("small", null, "Categories"),
                    el("strong", null, String(stats.totalCategories))
                )
            ),

            el("div", { className: "admin-panel-card" },
                el("div", { className: "admin-panel-head" },
                    el("div", null,
                        el("h3", null, "Portal Status"),
                        el("p", null, stats.maintenanceMode
                            ? "Maintenance mode is active. Public visitors see the maintenance notice."
                            : "Public portal is live and accessible to all visitors without login.")
                    ),
                    el("div", { className: "admin-row-actions" },
                        el("button", {
                            type: "button",
                            className: "admin-btn admin-btn-primary admin-btn-sm",
                            onClick: () => {
                                state.editingSiteId = null;
                                state.pendingLogo = null;
                                state.activeTab = "add-website";
                                render();
                            },
                        }, "+ Add Website"),
                        el("button", {
                            type: "button",
                            className: "admin-btn admin-btn-secondary admin-btn-sm",
                            onClick: () => {
                                state.activeTab = "maintenance";
                                render();
                            },
                        }, "Maintenance")
                    )
                )
            ),

            el("div", { className: "admin-panel-card" },
                el("div", { className: "admin-panel-head" },
                    el("div", null,
                        el("h3", null, "Recent Activity"),
                        el("p", null, "Latest administrator actions and security events.")
                    ),
                    el("button", {
                        type: "button",
                        className: "admin-btn admin-btn-secondary admin-btn-sm",
                        onClick: () => {
                            state.activeTab = "logs";
                            render();
                        },
                    }, "View All Logs")
                ),
                recentLogs.length === 0
                    ? el("p", { style: "color:var(--muted);font-size:13px;" }, "No activity recorded yet.")
                    : el("div", { className: "admin-log-list" },
                        ...recentLogs.map((item) =>
                            el("div", { className: "admin-log-item" },
                                el("div", null,
                                    el("strong", null, item.action),
                                    el("p", null, item.detail || item.actor)
                                ),
                                el("span", { className: "admin-log-time" }, formatTimestamp(item.timestamp))
                            )
                        )
                    )
            ),

            el("div", { className: "admin-panel-card" },
                el("div", { className: "admin-panel-head" },
                    el("div", null,
                        el("h3", null, "Architecture Ready for Expansion"),
                        el("p", null, "Planned modules prepared inside this BHARVIX admin structure.")
                    )
                ),
                el("div", { className: "admin-future-grid" },
                    el("div", { className: "admin-future-card" },
                        el("strong", null, "Software & Apps"),
                        el("small", null, "Extend website entries with versioned software products and downloads.")
                    ),
                    el("div", { className: "admin-future-card" },
                        el("strong", null, "AI Hub Management"),
                        el("small", null, "Connect server-side Gemini API routes once backend secrets are set.")
                    ),
                    el("div", { className: "admin-future-card" },
                        el("strong", null, "Database & Backups"),
                        el("small", null, "Ready to swap file store for PostgreSQL/Cloud SQL with encrypted backups.")
                    )
                )
            ),
        ];
    }

    function renderWebsitesTab() {
        const websites = state.data.websites || [];

        return el("div", { className: "admin-panel-card" },
            el("div", { className: "admin-panel-head" },
                el("div", null,
                    el("h3", null, "Website Management"),
                    el("p", null, "Manage websites displayed in the public portal directory. The official bharvix.in card is always preserved.")
                ),
                el("button", {
                    type: "button",
                    className: "admin-btn admin-btn-primary admin-btn-sm",
                    onClick: () => {
                        state.editingSiteId = null;
                        state.pendingLogo = null;
                        state.activeTab = "add-website";
                        render();
                    },
                }, "+ Add Website")
            ),
            websites.length === 0
                ? el("div", { className: "admin-notice admin-notice-info" },
                    "No additional websites added yet. Click \"+ Add Website\" to add your first BHARVIX platform."
                )
                : el("div", { className: "admin-table-wrap" },
                    el("table", { className: "admin-table" },
                        el("thead", null,
                            el("tr", null,
                                el("th", null, "Website"),
                                el("th", null, "Category"),
                                el("th", null, "Status"),
                                el("th", null, "Visibility"),
                                el("th", null, "Actions")
                            )
                        ),
                        el("tbody", null,
                            ...websites.map((site) => {
                                const logoSrc = safeDisplayImg(site.logo);
                                const thumb = el("div", { className: "admin-site-thumb" });
                                if (logoSrc) {
                                    const img = el("img", {
                                        src: logoSrc,
                                        alt: `${site.name} logo`,
                                        referrerPolicy: "no-referrer",
                                    });
                                    img.addEventListener("error", () => {
                                        thumb.textContent = (site.name || "B").charAt(0).toUpperCase();
                                    });
                                    thumb.appendChild(img);
                                } else {
                                    thumb.textContent = (site.name || "B").charAt(0).toUpperCase();
                                }

                                const currentStatus = String(site.status || "active").toLowerCase();
                                const statusSelectRow = el("select", {
                                    className: "admin-select",
                                    style: "min-height:34px;padding:4px 8px;font-size:12px;min-width:130px;",
                                    "aria-label": `Status for ${site.name}`,
                                    onChange: async (e) => {
                                        const nextStatus = e.target.value;
                                        try {
                                            await apiRequest(`/api/admin/websites/${encodeURIComponent(site.id)}`, {
                                                method: "PUT",
                                                body: { status: nextStatus },
                                            });
                                            await loadDashboardData();
                                            await refreshPublicPortal();
                                            showToast(`"${site.name}" status changed to ${nextStatus.replace("_", " ")}.`, "success");
                                            render();
                                        } catch (err) {
                                            showToast(err.message, "error");
                                            e.target.value = currentStatus;
                                        }
                                    },
                                },
                                    el("option", { value: "active", selected: currentStatus === "active" }, "Active"),
                                    el("option", { value: "coming_soon", selected: currentStatus === "coming_soon" }, "Coming Soon"),
                                    el("option", { value: "maintenance", selected: currentStatus === "maintenance" }, "Maintenance"),
                                    el("option", { value: "inactive", selected: currentStatus === "inactive" }, "Inactive"),
                                    el("option", { value: "draft", selected: currentStatus === "draft" }, "Draft")
                                );

                                return el("tr", null,
                                    el("td", null,
                                        el("div", { className: "admin-site-cell" },
                                            thumb,
                                            el("div", null,
                                                el("strong", null, site.name),
                                                el("small", null, site.url || "URL not set yet")
                                            )
                                        )
                                    ),
                                    el("td", null, site.category || "Digital Service"),
                                    el("td", null, statusSelectRow),
                                    el("td", null,
                                        el("button", {
                                            type: "button",
                                            className: "admin-btn admin-btn-secondary admin-btn-sm",
                                            onClick: async () => {
                                                try {
                                                    await apiRequest(`/api/admin/websites/${encodeURIComponent(site.id)}`, {
                                                        method: "PUT",
                                                        body: { visible: site.visible === false },
                                                    });
                                                    await loadDashboardData();
                                                    await refreshPublicPortal();
                                                    showToast(
                                                        site.visible === false
                                                            ? `"${site.name}" is now visible publicly.`
                                                            : `"${site.name}" is now hidden from public view.`,
                                                        "success"
                                                    );
                                                    render();
                                                } catch (err) {
                                                    showToast(err.message, "error");
                                                }
                                            },
                                        }, site.visible === false ? "Hidden · Show" : "Visible · Hide")
                                    ),
                                    el("td", null,
                                        el("div", { className: "admin-row-actions" },
                                            el("button", {
                                                type: "button",
                                                className: "admin-btn admin-btn-secondary admin-btn-sm",
                                                onClick: () => {
                                                    state.editingSiteId = site.id;
                                                    state.pendingLogo = site.logo || "";
                                                    state.activeTab = "add-website";
                                                    render();
                                                },
                                            }, "Edit"),
                                            el("button", {
                                                type: "button",
                                                className: "admin-btn admin-btn-danger admin-btn-sm",
                                                onClick: () => {
                                                    state.confirmAction = {
                                                        title: "Delete Website",
                                                        message: `Remove "${site.name}" permanently from the BHARVIX portal?`,
                                                        confirmLabel: "Delete",
                                                        onConfirm: async () => {
                                                            try {
                                                                await apiRequest(`/api/admin/websites/${encodeURIComponent(site.id)}`, {
                                                                    method: "DELETE",
                                                                });
                                                                await loadDashboardData();
                                                                await refreshPublicPortal();
                                                                showToast(`Deleted "${site.name}".`, "success");
                                                                render();
                                                            } catch (err) {
                                                                showToast(err.message, "error");
                                                            }
                                                        },
                                                    };
                                                    render();
                                                },
                                            }, "Delete")
                                        )
                                    )
                                );
                            })
                        )
                    )
                )
        );
    }

    function renderAddEditWebsiteTab() {
        const editingSite = state.editingSiteId
            ? (state.data.websites || []).find((s) => s.id === state.editingSiteId)
            : null;

        const categories = state.data.categories || ["Official", "Digital Service"];
        const currentLogo = state.pendingLogo !== null ? state.pendingLogo : (editingSite?.logo || "");

        const nameInput = el("input", {
            type: "text",
            id: "siteName",
            className: "admin-input",
            placeholder: "e.g. BHARVIX Tools Hub",
            value: editingSite?.name || "",
            required: true,
        });

        const urlInput = el("input", {
            type: "url",
            id: "siteUrl",
            className: "admin-input",
            placeholder: "https://tools.bharvix.in (optional for Coming Soon)",
            value: editingSite?.url || "",
            required: false,
        });

        const descInput = el("textarea", {
            id: "siteDescription",
            className: "admin-textarea",
            placeholder: "Brief description shown on the public portal card...",
            value: editingSite?.description || "",
        });

        const categorySelect = el("select", {
            id: "siteCategory",
            className: "admin-select",
        }, ...categories.map((cat) =>
            el("option", {
                value: cat,
                selected: (editingSite?.category || categories[0]) === cat,
            }, cat)
        ));

        const statusSelect = el("select", {
            id: "siteStatus",
            className: "admin-select",
        },
            el("option", { value: "active", selected: (editingSite?.status || "active") === "active" }, "Active (Live)"),
            el("option", { value: "coming_soon", selected: editingSite?.status === "coming_soon" }, "Coming Soon"),
            el("option", { value: "maintenance", selected: editingSite?.status === "maintenance" }, "Maintenance"),
            el("option", { value: "inactive", selected: editingSite?.status === "inactive" }, "Inactive (Hidden)"),
            el("option", { value: "draft", selected: editingSite?.status === "draft" }, "Draft (Hidden)")
        );

        const visibleCheckbox = el("input", {
            type: "checkbox",
            id: "siteVisible",
            checked: editingSite ? editingSite.visible !== false : true,
        });

        const logoUrlInput = el("input", {
            type: "text",
            id: "siteLogoUrl",
            className: "admin-input",
            placeholder: "https://... or upload an image below",
            value: currentLogo,
        });

        const previewBox = el("div", { className: "admin-logo-preview" });
        function updateLogoPreview(src) {
            previewBox.replaceChildren();
            const safe = safeDisplayImg(src);
            if (safe) {
                const img = el("img", { src: safe, alt: "Logo preview", referrerPolicy: "no-referrer" });
                img.addEventListener("error", () => {
                    previewBox.textContent = (nameInput.value || "B").charAt(0).toUpperCase();
                });
                previewBox.appendChild(img);
            } else {
                previewBox.textContent = (nameInput.value || "B").charAt(0).toUpperCase();
            }
        }
        updateLogoPreview(currentLogo);

        logoUrlInput.addEventListener("input", () => {
            state.pendingLogo = logoUrlInput.value.trim();
            updateLogoPreview(state.pendingLogo);
        });

        const fileInput = el("input", {
            type: "file",
            accept: "image/png,image/jpeg,image/webp,image/gif",
            className: "admin-input",
            onChange: async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                    const uploadedUrl = await uploadLogoFile(file);
                    state.pendingLogo = uploadedUrl;
                    logoUrlInput.value = uploadedUrl;
                    updateLogoPreview(uploadedUrl);
                    showToast("Logo uploaded securely.", "success");
                } catch (err) {
                    showToast(err.message, "error");
                } finally {
                    fileInput.value = "";
                }
            },
        });

        const saveBtn = el("button", {
            type: "submit",
            className: "admin-btn admin-btn-primary",
        }, editingSite ? "Save Changes" : "Add Website");

        const form = el("form", {
            className: "admin-form",
            onSubmit: async (e) => {
                e.preventDefault();
                saveBtn.disabled = true;
                try {
                    const payload = {
                        name: nameInput.value.trim(),
                        url: urlInput.value.trim(),
                        description: descInput.value.trim(),
                        category: categorySelect.value,
                        status: statusSelect.value,
                        visible: visibleCheckbox.checked,
                        logo: logoUrlInput.value.trim(),
                    };

                    if (editingSite) {
                        await apiRequest(`/api/admin/websites/${encodeURIComponent(editingSite.id)}`, {
                            method: "PUT",
                            body: payload,
                        });
                        showToast(`Updated "${payload.name}".`, "success");
                    } else {
                        await apiRequest("/api/admin/websites", {
                            method: "POST",
                            body: payload,
                        });
                        showToast(`Added "${payload.name}" to portal.`, "success");
                    }

                    state.editingSiteId = null;
                    state.pendingLogo = null;
                    await loadDashboardData();
                    await refreshPublicPortal();
                    state.activeTab = "websites";
                    render();
                } catch (err) {
                    showToast(err.message, "error");
                    saveBtn.disabled = false;
                }
            },
        },
            el("div", { className: "admin-form-grid" },
                el("div", { className: "admin-field" },
                    el("label", { for: "siteName" }, "Website Name"),
                    nameInput
                ),
                el("div", { className: "admin-field" },
                    el("label", { for: "siteUrl" }, "Website URL"),
                    urlInput
                ),
                el("div", { className: "admin-field" },
                    el("label", { for: "siteCategory" }, "Category"),
                    categorySelect
                ),
                el("div", { className: "admin-field" },
                    el("label", { for: "siteStatus" }, "Status"),
                    statusSelect
                ),
                el("div", { className: "admin-field admin-field-full" },
                    el("label", { for: "siteDescription" }, "Description"),
                    descInput
                ),
                el("div", { className: "admin-field admin-field-full" },
                    el("label", null, "Website Logo"),
                    el("div", { className: "admin-logo-preview-row" },
                        previewBox,
                        el("div", { style: "flex:1;min-width:220px;display:grid;gap:8px;" },
                            logoUrlInput,
                            fileInput,
                            el("small", null, "Accepts PNG, JPG, WEBP, or GIF up to 1 MB. Uploaded files are validated server-side.")
                        )
                    )
                ),
                el("div", { className: "admin-field admin-field-full" },
                    el("div", { className: "admin-switch-row" },
                        el("div", null,
                            el("strong", null, "Visible on Public Portal"),
                            el("small", null, "When disabled, this card stays hidden from public visitors.")
                        ),
                        el("label", { className: "admin-switch" },
                            visibleCheckbox,
                            el("span", { className: "admin-slider" })
                        )
                    )
                )
            ),
            el("div", { className: "admin-row-actions", style: "margin-top:6px;" },
                saveBtn,
                el("button", {
                    type: "button",
                    className: "admin-btn admin-btn-secondary",
                    onClick: () => {
                        state.editingSiteId = null;
                        state.pendingLogo = null;
                        state.activeTab = "websites";
                        render();
                    },
                }, "Cancel")
            )
        );

        return el("div", { className: "admin-panel-card" },
            el("div", { className: "admin-panel-head" },
                el("div", null,
                    el("h3", null, editingSite ? `Edit Website: ${editingSite.name}` : "Add New Website"),
                    el("p", null, "All entries are saved on the server and synced live to the public portal.")
                )
            ),
            form
        );
    }

    function renderCategoriesTab() {
        const categories = state.data.categories || [];
        const newCatInput = el("input", {
            type: "text",
            className: "admin-input",
            placeholder: "New category name (e.g. Education)",
            style: "max-width:340px;",
            required: true,
        });

        const form = el("form", {
            className: "admin-row-actions",
            style: "flex-wrap:wrap;",
            onSubmit: async (e) => {
                e.preventDefault();
                try {
                    await apiRequest("/api/admin/categories", {
                        method: "POST",
                        body: { name: newCatInput.value.trim() },
                    });
                    await loadDashboardData();
                    await refreshPublicPortal();
                    showToast("Category added.", "success");
                    render();
                } catch (err) {
                    showToast(err.message, "error");
                }
            },
        },
            newCatInput,
            el("button", { type: "submit", className: "admin-btn admin-btn-primary" }, "Add Category")
        );

        return el("div", { className: "admin-panel-card" },
            el("div", { className: "admin-panel-head" },
                el("div", null,
                    el("h3", null, "Website Categories"),
                    el("p", null, "Organize websites into filterable categories shown in the public directory.")
                )
            ),
            form,
            el("div", { className: "admin-category-list" },
                ...categories.map((cat) =>
                    el("div", { className: "admin-category-row" },
                        el("strong", null, cat),
                        cat.toLowerCase() === "official"
                            ? el("span", { style: "font-size:11px;color:var(--muted);" }, "Default")
                            : el("button", {
                                type: "button",
                                className: "admin-btn admin-btn-danger admin-btn-sm",
                                onClick: async () => {
                                    try {
                                        await apiRequest(`/api/admin/categories/${encodeURIComponent(cat)}`, {
                                            method: "DELETE",
                                        });
                                        await loadDashboardData();
                                        await refreshPublicPortal();
                                        showToast(`Removed "${cat}".`, "success");
                                        render();
                                    } catch (err) {
                                        showToast(err.message, "error");
                                    }
                                },
                            }, "Remove")
                    )
                )
            )
        );
    }

    function renderBrandingTab() {
        const b = state.data.branding || {};
        const currentLogo = state.pendingBrandLogo !== null ? state.pendingBrandLogo : (b.logoUrl || "");

        const brandName = el("input", { className: "admin-input", value: b.brandName || "BHARVIX" });
        const heroTag = el("input", { className: "admin-input", value: b.heroTag || "" });
        const heroHeading = el("input", { className: "admin-input", value: b.heroHeading || "" });
        const heroAccent = el("input", { className: "admin-input", value: b.heroHeadingAccent || "" });
        const heroSuffix = el("input", { className: "admin-input", value: b.heroHeadingSuffix || "" });
        const tagline = el("input", { className: "admin-input", value: b.tagline || "" });
        const heroDesc = el("textarea", { className: "admin-textarea", value: b.heroDescription || "" });
        const logoUrl = el("input", { className: "admin-input", value: currentLogo, placeholder: "https://... or upload below" });

        const previewBox = el("div", { className: "admin-logo-preview" });
        function updatePreview(src) {
            previewBox.replaceChildren();
            const safe = safeDisplayImg(src);
            if (safe) {
                const img = el("img", { src: safe, alt: "Brand logo preview", referrerPolicy: "no-referrer" });
                img.addEventListener("error", () => {
                    previewBox.textContent = (brandName.value || "B").charAt(0).toUpperCase();
                });
                previewBox.appendChild(img);
            } else {
                previewBox.textContent = (brandName.value || "B").charAt(0).toUpperCase();
            }
        }
        updatePreview(currentLogo);

        logoUrl.addEventListener("input", () => {
            state.pendingBrandLogo = logoUrl.value.trim();
            updatePreview(state.pendingBrandLogo);
        });

        const fileInput = el("input", {
            type: "file",
            accept: "image/png,image/jpeg,image/webp,image/gif",
            className: "admin-input",
            onChange: async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                    const uploaded = await uploadLogoFile(file);
                    state.pendingBrandLogo = uploaded;
                    logoUrl.value = uploaded;
                    updatePreview(uploaded);
                    showToast("Brand logo uploaded.", "success");
                } catch (err) {
                    showToast(err.message, "error");
                } finally {
                    fileInput.value = "";
                }
            },
        });

        const form = el("form", {
            className: "admin-form",
            onSubmit: async (e) => {
                e.preventDefault();
                try {
                    await apiRequest("/api/admin/branding", {
                        method: "PUT",
                        body: {
                            brandName: brandName.value.trim(),
                            heroTag: heroTag.value.trim(),
                            heroHeading: heroHeading.value.trim(),
                            heroHeadingAccent: heroAccent.value.trim(),
                            heroHeadingSuffix: heroSuffix.value.trim(),
                            tagline: tagline.value.trim(),
                            heroDescription: heroDesc.value.trim(),
                            logoUrl: logoUrl.value.trim(),
                        },
                    });
                    state.pendingBrandLogo = null;
                    await loadDashboardData();
                    await refreshPublicPortal();
                    showToast("Homepage branding updated live.", "success");
                    render();
                } catch (err) {
                    showToast(err.message, "error");
                }
            },
        },
            el("div", { className: "admin-form-grid" },
                el("div", { className: "admin-field" },
                    el("label", null, "Brand Name"),
                    brandName
                ),
                el("div", { className: "admin-field" },
                    el("label", null, "Hero Eyebrow Tag"),
                    heroTag
                ),
                el("div", { className: "admin-field" },
                    el("label", null, "Hero Heading (Start)"),
                    heroHeading
                ),
                el("div", { className: "admin-field" },
                    el("label", null, "Hero Heading (Highlighted Blue)"),
                    heroAccent
                ),
                el("div", { className: "admin-field" },
                    el("label", null, "Hero Heading (End)"),
                    heroSuffix
                ),
                el("div", { className: "admin-field" },
                    el("label", null, "Tagline"),
                    tagline
                ),
                el("div", { className: "admin-field admin-field-full" },
                    el("label", null, "Hero Description"),
                    heroDesc
                ),
                el("div", { className: "admin-field admin-field-full" },
                    el("label", null, "Brand Logo Management"),
                    el("div", { className: "admin-logo-preview-row" },
                        previewBox,
                        el("div", { style: "flex:1;min-width:220px;display:grid;gap:8px;" },
                            logoUrl,
                            fileInput,
                            el("div", { className: "admin-row-actions" },
                                el("button", {
                                    type: "button",
                                    className: "admin-btn admin-btn-secondary admin-btn-sm",
                                    onClick: () => {
                                        state.pendingBrandLogo = "";
                                        logoUrl.value = "";
                                        updatePreview("");
                                    },
                                }, "Use Default \"B\" Logo")
                            )
                        )
                    )
                )
            ),
            el("div", { className: "admin-row-actions" },
                el("button", { type: "submit", className: "admin-btn admin-btn-primary" }, "Save Branding")
            )
        );

        return el("div", { className: "admin-panel-card" },
            el("div", { className: "admin-panel-head" },
                el("div", null,
                    el("h3", null, "Homepage Branding & Logo"),
                    el("p", null, "Update the homepage title, description, tagline, and brand logo.")
                )
            ),
            form
        );
    }

    function renderMaintenanceTab() {
        const m = state.data.maintenance || {};
        const enabledInput = el("input", { type: "checkbox", checked: Boolean(m.enabled) });
        const msgInput = el("textarea", {
            className: "admin-textarea",
            value: m.message || "",
            placeholder: "Message displayed to public visitors during maintenance...",
        });

        const form = el("form", {
            className: "admin-form",
            onSubmit: async (e) => {
                e.preventDefault();
                try {
                    await apiRequest("/api/admin/maintenance", {
                        method: "PUT",
                        body: {
                            enabled: enabledInput.checked,
                            message: msgInput.value.trim(),
                        },
                    });
                    await loadDashboardData();
                    await refreshPublicPortal();
                    showToast(
                        enabledInput.checked ? "Maintenance mode enabled." : "Portal is back online.",
                        "success"
                    );
                    render();
                } catch (err) {
                    showToast(err.message, "error");
                }
            },
        },
            el("div", { className: "admin-switch-row" },
                el("div", null,
                    el("strong", null, "Enable Maintenance Mode"),
                    el("small", null, "Shows a full-screen notice to public visitors while keeping Admin Login accessible.")
                ),
                el("label", { className: "admin-switch" },
                    enabledInput,
                    el("span", { className: "admin-slider" })
                )
            ),
            el("div", { className: "admin-field" },
                el("label", null, "Maintenance Message"),
                msgInput
            ),
            el("div", { className: "admin-row-actions" },
                el("button", { type: "submit", className: "admin-btn admin-btn-primary" }, "Save Maintenance Settings")
            )
        );

        return el("div", { className: "admin-panel-card" },
            el("div", { className: "admin-panel-head" },
                el("div", null,
                    el("h3", null, "Maintenance Mode"),
                    el("p", null, "Temporarily pause public access during updates.")
                )
            ),
            form
        );
    }

    function renderContactTab() {
        const c = state.data.contact || {};
        const waNum = el("input", { className: "admin-input", value: c.whatsappNumber || "", placeholder: "919455112247" });
        const waDisplay = el("input", { className: "admin-input", value: c.whatsappDisplay || "", placeholder: "+91 94551 12247" });
        const email = el("input", { type: "email", className: "admin-input", value: c.email || "" });
        const ig = el("input", { className: "admin-input", value: c.instagramHandle || "", placeholder: "ia.mmanish" });
        const advWa = el("input", { className: "admin-input", value: c.advocateWhatsapp || "", placeholder: "919118466900" });
        const advHead = el("input", { className: "admin-input", value: c.advocateHeading || "" });
        const advDesc = el("textarea", { className: "admin-textarea", value: c.advocateDescription || "" });

        const form = el("form", {
            className: "admin-form",
            onSubmit: async (e) => {
                e.preventDefault();
                try {
                    await apiRequest("/api/admin/contact", {
                        method: "PUT",
                        body: {
                            whatsappNumber: waNum.value.trim(),
                            whatsappDisplay: waDisplay.value.trim(),
                            email: email.value.trim(),
                            instagramHandle: ig.value.trim(),
                            advocateWhatsapp: advWa.value.trim(),
                            advocateHeading: advHead.value.trim(),
                            advocateDescription: advDesc.value.trim(),
                        },
                    });
                    await loadDashboardData();
                    await refreshPublicPortal();
                    showToast("Contact information updated.", "success");
                    render();
                } catch (err) {
                    showToast(err.message, "error");
                }
            },
        },
            el("div", { className: "admin-form-grid" },
                el("div", { className: "admin-field" },
                    el("label", null, "WhatsApp Number (digits only)"),
                    waNum
                ),
                el("div", { className: "admin-field" },
                    el("label", null, "WhatsApp Display Text"),
                    waDisplay
                ),
                el("div", { className: "admin-field" },
                    el("label", null, "Email Address"),
                    email
                ),
                el("div", { className: "admin-field" },
                    el("label", null, "Instagram Handle (without @)"),
                    ig
                ),
                el("div", { className: "admin-field" },
                    el("label", null, "Advocate WhatsApp Number"),
                    advWa
                ),
                el("div", { className: "admin-field" },
                    el("label", null, "Advocate Card Heading"),
                    advHead
                ),
                el("div", { className: "admin-field admin-field-full" },
                    el("label", null, "Advocate Card Description"),
                    advDesc
                )
            ),
            el("div", { className: "admin-row-actions" },
                el("button", { type: "submit", className: "admin-btn admin-btn-primary" }, "Save Contact Details")
            )
        );

        return el("div", { className: "admin-panel-card" },
            el("div", { className: "admin-panel-head" },
                el("div", null,
                    el("h3", null, "Contact Information Management"),
                    el("p", null, "Updates the Contact panel, Advocate Legal Assistance card, and footer links.")
                )
            ),
            form
        );
    }

    function renderLogsTab() {
        const logs = state.data.logs || [];

        return el("div", { className: "admin-panel-card" },
            el("div", { className: "admin-panel-head" },
                el("div", null,
                    el("h3", null, "Activity Logs"),
                    el("p", null, "Audit trail of admin logins, failed attempts, and portal updates.")
                ),
                logs.length > 0
                    ? el("button", {
                        type: "button",
                        className: "admin-btn admin-btn-danger admin-btn-sm",
                        onClick: () => {
                            state.confirmAction = {
                                title: "Clear Activity Logs",
                                message: "Remove all previous activity entries? A new log entry will record this action.",
                                confirmLabel: "Clear Logs",
                                onConfirm: async () => {
                                    try {
                                        await apiRequest("/api/admin/logs", { method: "DELETE" });
                                        await loadDashboardData();
                                        showToast("Activity logs cleared.", "success");
                                        render();
                                    } catch (err) {
                                        showToast(err.message, "error");
                                    }
                                },
                            };
                            render();
                        },
                    }, "Clear Logs")
                    : null
            ),
            logs.length === 0
                ? el("p", { style: "color:var(--muted);font-size:13px;" }, "No activity recorded yet.")
                : el("div", { className: "admin-log-list" },
                    ...logs.map((item) =>
                        el("div", { className: "admin-log-item" },
                            el("div", null,
                                el("strong", null, item.action),
                                el("p", null, `${item.detail} (${item.actor})`)
                            ),
                            el("span", { className: "admin-log-time" }, formatTimestamp(item.timestamp))
                        )
                    )
                )
        );
    }

    function renderSecurityTab() {
        const admin = state.data.admin || {};
        const currentPw = createPasswordField(
            "secCurrentPassword",
            "Current Password",
            "Enter your current password",
            "current-password"
        );
        const newLoginId = el("input", {
            type: "text",
            id: "secNewLoginId",
            className: "admin-input",
            value: admin.loginId || "",
            placeholder: "New Login ID",
            autocomplete: "username",
        });
        const newPw = createPasswordField(
            "secNewPassword",
            "New Password (optional)",
            "Leave blank to keep current password",
            "new-password",
            "Min 8 characters with uppercase, lowercase, number, and special character."
        );
        newPw.input.required = false;

        const confirmPw = createPasswordField(
            "secConfirmPassword",
            "Confirm New Password",
            "Re-enter new password",
            "new-password"
        );
        confirmPw.input.required = false;

        const saveBtn = el("button", {
            type: "submit",
            className: "admin-btn admin-btn-primary",
        }, "Update Credentials");

        const form = el("form", {
            className: "admin-form",
            onSubmit: async (e) => {
                e.preventDefault();
                state.errorMessage = "";
                state.successMessage = "";

                if (newPw.input.value && newPw.input.value !== confirmPw.input.value) {
                    state.errorMessage = "New password and confirm password do not match.";
                    render();
                    return;
                }

                saveBtn.disabled = true;
                try {
                    const res = await apiRequest("/api/admin/account", {
                        method: "PUT",
                        body: {
                            currentPassword: currentPw.input.value,
                            newLoginId: newLoginId.value.trim(),
                            newPassword: newPw.input.value,
                            confirmPassword: confirmPw.input.value,
                        },
                    });
                    if (state.session) {
                        state.session.loginId = res.loginId;
                    }
                    await loadDashboardData();
                    state.successMessage = "Admin credentials updated securely. Other active sessions were invalidated.";
                    showToast("Admin credentials updated.", "success");
                    render();
                } catch (err) {
                    state.errorMessage = err.message || "Could not update credentials.";
                    render();
                }
            },
        },
            state.errorMessage
                ? el("div", { className: "admin-notice admin-notice-error", role: "alert" }, state.errorMessage)
                : null,
            state.successMessage
                ? el("div", { className: "admin-notice admin-notice-success", role: "status" }, state.successMessage)
                : null,
            currentPw.field,
            el("div", { className: "admin-field" },
                el("label", { for: "secNewLoginId" }, "Admin Login ID"),
                newLoginId
            ),
            el("div", { className: "admin-form-grid" },
                newPw.field,
                confirmPw.field
            ),
            el("div", { className: "admin-row-actions" }, saveBtn)
        );

        return [
            el("div", { className: "admin-panel-card" },
                el("div", { className: "admin-panel-head" },
                    el("div", null,
                        el("h3", null, "Account & Security"),
                        el("p", null, "Change your administrator Login ID or rotate your password safely.")
                    )
                ),
                el("div", { className: "admin-notice admin-notice-info" },
                    `Active Admin ID: ${admin.loginId || "—"}  ·  Role: ${admin.role || "super_admin"}  ·  Last updated: ${formatTimestamp(admin.updatedAt)}`
                ),
                form
            ),
        ];
    }

    function renderActiveTabContent() {
        switch (state.activeTab) {
            case "websites": return renderWebsitesTab();
            case "add-website": return renderAddEditWebsiteTab();
            case "categories": return renderCategoriesTab();
            case "branding": return renderBrandingTab();
            case "maintenance": return renderMaintenanceTab();
            case "contact": return renderContactTab();
            case "logs": return renderLogsTab();
            case "security": return renderSecurityTab();
            case "overview":
            default:
                return renderOverviewTab();
        }
    }

    function renderDashboard() {
        if (!state.data) return renderLoginModal();
        const currentTabMeta = TAB_ITEMS.find((t) => t.id === state.activeTab) || TAB_ITEMS[0];

        const sidebar = el("aside", {
            className: `admin-sidebar${state.sidebarOpen ? " open" : ""}`,
        },
            el("div", { className: "admin-sidebar-head" },
                el("div", { className: "admin-sidebar-brand" },
                    el("div", { className: "admin-login-badge" }, "B"),
                    el("div", null,
                        el("strong", null, "BHARVIX"),
                        el("small", null, "ADMIN PANEL")
                    )
                ),
                state.sidebarOpen
                    ? el("button", {
                        type: "button",
                        className: "admin-close-btn",
                        style: "position:static;",
                        "aria-label": "Close sidebar",
                        onClick: () => {
                            state.sidebarOpen = false;
                            render();
                        },
                    }, "×")
                    : null
            ),
            el("nav", { className: "admin-nav-group", "aria-label": "Admin sections" },
                ...TAB_ITEMS.map((item) =>
                    el("button", {
                        type: "button",
                        className: `admin-nav-item${state.activeTab === item.id ? " active" : ""}`,
                        onClick: () => {
                            state.activeTab = item.id;
                            state.errorMessage = "";
                            state.successMessage = "";
                            state.sidebarOpen = false;
                            if (item.id !== "add-website") {
                                state.editingSiteId = null;
                                state.pendingLogo = null;
                            }
                            render();
                        },
                    }, item.label)
                )
            ),
            el("div", { className: "admin-sidebar-footer" },
                el("button", {
                    type: "button",
                    className: "admin-btn admin-btn-secondary admin-btn-full",
                    onClick: closeAdminPortal,
                }, "View Public Site"),
                el("button", {
                    type: "button",
                    className: "admin-btn admin-btn-danger admin-btn-full",
                    onClick: handleLogout,
                }, "Logout")
            )
        );

        const themeBtn = el("button", {
            type: "button",
            className: "admin-btn admin-btn-secondary admin-btn-sm",
            onClick: () => {
                const publicToggle = document.getElementById("themeToggle");
                if (publicToggle) publicToggle.click();
            },
        }, "Theme");

        const topbar = el("header", { className: "admin-topbar" },
            el("div", { className: "admin-topbar-left" },
                el("button", {
                    type: "button",
                    className: "admin-mobile-nav-btn",
                    "aria-label": "Open admin menu",
                    onClick: () => {
                        state.sidebarOpen = !state.sidebarOpen;
                        render();
                    },
                }, "☰"),
                el("h2", { className: "admin-topbar-title" }, currentTabMeta.label)
            ),
            el("div", { className: "admin-topbar-actions" },
                el("span", { className: "admin-session-meta" }, formatRemaining(state.session?.expiresAt)),
                themeBtn,
                el("button", {
                    type: "button",
                    className: "admin-btn admin-btn-danger admin-btn-sm",
                    onClick: handleLogout,
                }, "Logout")
            )
        );

        const content = el("main", { className: "admin-content" },
            renderActiveTabContent()
        );

        return el("div", { className: "admin-shell" },
            sidebar,
            el("div", { className: "admin-main" }, topbar, content)
        );
    }

    function render() {
        adminRoot.replaceChildren();
        if (state.view === "closed") return;

        let viewNode = null;
        if (state.view === "static-notice") {
            viewNode = renderStaticNotice();
        } else if (state.view === "login") {
            viewNode = renderLoginModal();
        } else if (state.view === "dashboard") {
            viewNode = renderDashboard();
        }

        if (viewNode) {
            adminRoot.appendChild(viewNode);
            if (state.view === "login") {
                const loginField = adminRoot.querySelector("#adminLoginId");
                if (loginField) loginField.focus();
            }
        }

        const confirmNode = renderConfirmModal();
        if (confirmNode) adminRoot.appendChild(confirmNode);
    }
});
