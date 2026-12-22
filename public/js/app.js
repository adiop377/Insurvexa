(function () {
  const csrfMeta = document.querySelector('meta[name="csrf-token"]');
  const csrfToken = csrfMeta ? csrfMeta.getAttribute('content') : '';

  window.getCsrfToken = () => csrfToken;

  function syncScrollLock() {
    const sb = document.getElementById('sidebar');
    const drawerOpen = sb && window.innerWidth < 1024 && !sb.classList.contains('-translate-x-full');
    const modalOpen = Boolean(document.querySelector('div[id^="modal-"]:not(.hidden)'));
    document.body.classList.toggle('scroll-locked', Boolean(drawerOpen || modalOpen));
  }

  window.toggleSidebar = function (open) {
    const sb = document.getElementById('sidebar');
    const bd = document.getElementById('sidebar-backdrop');
    const btn = document.getElementById('mobile-menu-btn');
    if (!sb) return;
    if (open) {
      sb.classList.remove('-translate-x-full');
      if (bd) bd.classList.remove('hidden');
      if (btn) btn.setAttribute('aria-expanded', 'true');
    } else {
      sb.classList.add('-translate-x-full');
      if (bd) bd.classList.add('hidden');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
    syncScrollLock();
  };

  window.toggleDesktopSidebar = function () {
    const collapsed = document.documentElement.classList.toggle('sidebar-collapsed');
    try {
      localStorage.setItem('insurvexa.sidebarCollapsed', collapsed ? '1' : '0');
    } catch (_) {}
    // Resize Chart.js canvases cleanly after sidebar transition
    setTimeout(() => window.dispatchEvent(new Event('resize')), 240);
  };

  window.openModal = function (id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('hidden');
    syncScrollLock();
    // Focus first focusable input smoothly on desktop
    if (window.innerWidth >= 768) {
      const firstInput = el.querySelector('input:not([type="hidden"]), select, textarea');
      if (firstInput) setTimeout(() => firstInput.focus(), 50);
    }
  };

  window.closeModal = function (id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
    syncScrollLock();
  };

  window.showToast = function (message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const colors = {
      success: 'bg-emerald-600 text-white',
      error: 'bg-rose-600 text-white',
      warning: 'bg-amber-600 text-white',
      info: 'bg-slate-800 text-white',
    };
    const toast = document.createElement('div');
    toast.className = `toast-enter pointer-events-auto px-4 py-3 rounded-lg shadow-lg text-sm font-medium flex items-center justify-between gap-3 ${colors[type] || colors.info}`;
    const span = document.createElement('span');
    span.textContent = message;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'opacity-80 hover:opacity-100 text-sm min-w-[28px] min-h-[28px]';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.textContent = '✕';
    closeBtn.onclick = () => toast.remove();
    toast.appendChild(span);
    toast.appendChild(closeBtn);
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 4500);
  };

  window.toggleTheme = async function () {
    const isDark = document.documentElement.classList.toggle('dark');
    const theme = isDark ? 'dark' : 'light';
    try {
      await fetch('/api/v1/me/theme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ theme }),
      });
    } catch (_) {}
  };

  function updateBadge(count) {
    const badge = document.getElementById('notif-badge');
    if (!badge) return;
    if (count > 0) {
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  async function fetchNotifications() {
    try {
      const res = await fetch('/api/v1/notifications?limit=10');
      if (!res.ok) return;
      const json = await res.json();
      if (!json.success) return;
      updateBadge(json.data.unread || 0);
      const list = document.getElementById('notif-list');
      if (!list) return;
      const items = json.data.items || [];
      if (!items.length) {
        list.innerHTML = '<div class="p-6 text-center text-xs text-slate-400">No notifications yet.</div>';
        return;
      }
      list.innerHTML = items.map((n) => {
        const bg = n.is_read ? '' : 'bg-brand-50/50 dark:bg-brand-950/20';
        const title = escapeHtml(n.title);
        const msg = escapeHtml(n.message);
        const link = n.link ? escapeHtml(n.link) : '/notifications';
        return `<a href="${link}" onclick="markNotificationRead('${escapeHtml(n.id)}')" class="block px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 ${bg}">
          <div class="text-xs font-semibold text-slate-900 dark:text-white">${title}</div>
          <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">${msg}</div>
        </a>`;
      }).join('');
    } catch (_) {}
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  window.toggleNotifications = function () {
    const dd = document.getElementById('notif-dropdown');
    const btn = document.getElementById('notif-btn');
    if (!dd) return;
    const isHidden = dd.classList.toggle('hidden');
    if (btn) btn.setAttribute('aria-expanded', String(!isHidden));
    if (!isHidden) fetchNotifications();
  };

  window.markNotificationRead = async function (id) {
    try {
      await fetch(`/api/v1/notifications/${id}/read`, {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken },
      });
    } catch (_) {}
  };

  window.markAllNotificationsRead = async function () {
    try {
      await fetch('/api/v1/notifications/read-all', {
        method: 'POST',
        headers: { 'X-CSRF-Token': csrfToken },
      });
      updateBadge(0);
      fetchNotifications();
    } catch (_) {}
  };

  // Close dropdowns / modals / mobile drawer on outside click or Escape
  document.addEventListener('click', (e) => {
    const wrap = document.getElementById('notif-wrapper');
    const dd = document.getElementById('notif-dropdown');
    const btn = document.getElementById('notif-btn');
    if (wrap && dd && !wrap.contains(e.target)) {
      dd.classList.add('hidden');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
    // Tap backdrop to close modal
    if (e.target && e.target.id && e.target.id.startsWith('modal-')) {
      window.closeModal(e.target.id);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('div[id^="modal-"]:not(.hidden)').forEach((m) => m.classList.add('hidden'));
      const dd = document.getElementById('notif-dropdown');
      if (dd) dd.classList.add('hidden');
      window.toggleSidebar(false);
    }
  });

  // Reset mobile drawer cleanly when resizing up to desktop
  window.addEventListener('resize', () => {
    if (window.innerWidth >= 1024) {
      const bd = document.getElementById('sidebar-backdrop');
      if (bd) bd.classList.add('hidden');
    }
    syncScrollLock();
  });

  // PWA install prompt handler
  let deferredInstallPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const installBtn = document.getElementById('pwa-install-btn');
    if (installBtn) {
      installBtn.classList.remove('hidden');
      installBtn.onclick = async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        installBtn.classList.add('hidden');
      };
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    if (window.lucide) lucide.createIcons();
    if (window.__FLASH__ && window.__FLASH__.message) {
      window.showToast(window.__FLASH__.message, window.__FLASH__.type || 'info');
    }

    // Auto-close mobile drawer after clicking a navigation item
    const sidebar = document.getElementById('sidebar');
    if (sidebar) {
      sidebar.querySelectorAll('nav a').forEach((link) => {
        link.addEventListener('click', () => {
          if (window.innerWidth < 1024) window.toggleSidebar(false);
        });
      });

      // Swipe-left gesture to dismiss mobile drawer
      let touchStartX = null;
      sidebar.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length === 1) touchStartX = e.touches[0].clientX;
      }, { passive: true });
      sidebar.addEventListener('touchend', (e) => {
        if (touchStartX === null || !e.changedTouches || !e.changedTouches.length) return;
        const deltaX = e.changedTouches[0].clientX - touchStartX;
        touchStartX = null;
        if (deltaX < -60 && window.innerWidth < 1024) {
          window.toggleSidebar(false);
        }
      }, { passive: true });
    }

    fetchNotifications();

    // Real-time Socket.IO connection
    if (window.io) {
      try {
        const socket = window.io();
        socket.on('notification:new', (n) => {
          window.showToast(`${n.title}: ${n.message}`, 'info');
          fetchNotifications();
        });
        socket.on('notification:count', (data) => updateBadge(data.unread || 0));
      } catch (_) {}
    }

    // Register static-only Service Worker (never caches auth/API/private docs)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  });
})();
