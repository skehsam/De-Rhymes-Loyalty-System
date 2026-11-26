// ============================================================
// announcements.js — staff publishing and customer-facing posts
// ============================================================

const Announcements = {
  async init() {
    document.getElementById('announcement-form').addEventListener('submit', event => this.publish(event));
    document.getElementById('announcement-files').addEventListener('change', () => this.updateFileSummary());
    document.getElementById('announcement-qr-content').addEventListener('input',
      Utils.debounce(() => this.previewQr(), 250));
    document.getElementById('announcement-list').addEventListener('click', event => {
      const button = event.target.closest('[data-delete-announcement]');
      if (button) this.remove(button.dataset.deleteAnnouncement);
    });
    this.updateFileSummary();
    await this.load();
  },

  async load() {
    const posts = await DB.listAnnouncements();
    const host = document.getElementById('announcement-list');
    host.innerHTML = posts.length ? posts.map(post => `
      <article class="staff-announcement">
        <div><h3>${Utils.escapeHtml(post.title)}</h3><span class="hint">${Utils.escapeHtml(Utils.formatDate(post.createdAt))} · ${Utils.escapeHtml(post.authorName || 'Staff')}</span></div>
        <p>${Utils.escapeHtml(post.body).replace(/\n/g, '<br>')}</p>
        <div class="announcement-attachments">${Utils.renderAnnouncementAttachments(post.attachments)}</div>
        ${Utils.announcementQrMarkup(post.qrContent)}
        <button type="button" class="btn btn-sm btn-danger" data-delete-announcement="${Utils.escapeHtml(post.id)}">Remove post</button>
      </article>`).join('') : '<div class="empty-state">No announcements published yet.</div>';
    await Utils.renderAnnouncementQrCodes(host);
  },

  updateFileSummary() {
    const files = Array.from(document.getElementById('announcement-files').files || []);
    document.getElementById('announcement-files-summary').textContent = files.length
      ? files.map(file => `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`).join(' · ')
      : '';
  },

  async previewQr() {
    const value = document.getElementById('announcement-qr-content').value.trim();
    const canvas = document.getElementById('announcement-qr-preview');
    const status = document.getElementById('announcement-qr-status');
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!value) {
      canvas.style.display = 'none';
      status.textContent = '';
      return;
    }
    canvas.style.display = '';
    try {
      await Codes.renderQR(canvas, value);
      status.textContent = '';
    } catch (err) {
      console.error('Announcement QR preview failed', err);
      status.textContent = 'QR preview unavailable. Check your connection.';
    }
  },

  async publish(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const error = document.getElementById('announcement-error');
    const title = document.getElementById('announcement-title').value.trim();
    const body = document.getElementById('announcement-body').value.trim();
    const files = Array.from(document.getElementById('announcement-files').files || []);
    const links = document.getElementById('announcement-links').value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const qrContent = document.getElementById('announcement-qr-content').value.trim();
    error.textContent = '';
    if (!title || !body) {
      error.textContent = 'Add a headline and message before publishing.';
      return;
    }
    if (!Auth.can('manageAnnouncements')) {
      error.textContent = 'You do not have permission to publish announcements.';
      return;
    }
    button.disabled = true;
    button.textContent = 'Publishing…';
    document.getElementById('announcement-upload-status').textContent = files.length
      ? `Uploading ${files.length} file${files.length === 1 ? '' : 's'} and publishing…`
      : 'Publishing…';
    try {
      await DB.publishAnnouncement({
        title, body,
        authorUid: Auth.currentUser.uid,
        authorName: Auth.profile.name || Auth.currentUser.email,
        files, links, qrContent,
      });
      form.reset();
      this.updateFileSummary();
      await this.previewQr();
      await this.load();
      Utils.toast('Announcement published to customers', 'success');
    } catch (err) {
      console.error('Announcement publish failed', err);
      error.textContent = err.message || 'Could not publish the announcement.';
    } finally {
      button.disabled = false;
      button.textContent = 'Publish to customers';
      document.getElementById('announcement-upload-status').textContent = '';
    }
  },

  async remove(id) {
    if (!confirm('Remove this announcement from the customer portal?')) return;
    try {
      const result = await DB.deleteAnnouncement(id);
      await this.load();
      Utils.toast(result.cleanupFailures
        ? 'Announcement removed, but some stored files could not be deleted.'
        : 'Announcement removed', result.cleanupFailures ? 'error' : 'success');
    } catch (err) {
      console.error('Announcement removal failed', err);
      try { await this.load(); }
      catch (refreshErr) { console.error('Could not refresh announcements after removal', refreshErr); }
      Utils.toast(err.message || 'Could not remove the announcement', 'error');
    }
  },
};

window.Announcements = Announcements;
