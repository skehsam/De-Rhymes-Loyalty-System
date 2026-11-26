// ============================================================
// customer.js — customer account portal
// ============================================================

const Customer = {
  wired: false,
  pointsVisible: true,
  announcementIndex: 0,
  announcementTimer: null,
  cardRotation: { x: 0, y: 0 },
  cardFlipped: false,

  init() {
    this.setTheme(localStorage.getItem('customerTheme') || 'dark');
    if (!this.wired) {
      this.wired = true;
      document.getElementById('customer-logout').onclick = () => Auth.logout();
      document.getElementById('customer-theme-toggle').onclick = () => this.toggleTheme();
      document.getElementById('customer-stats').addEventListener('click', event => {
        if (event.target.closest('#customer-points-toggle')) this.togglePoints();
      });
      document.querySelector('.customer-announcement-banner').addEventListener('click', event => {
        const action = event.target.closest('[data-announcement-action]');
        if (action) {
          this.moveAnnouncement(action.dataset.announcementAction === 'next' ? 1 : -1);
          return;
        }
        const postButton = event.target.closest('[data-announcement-open]');
        if (postButton) this.openAnnouncement(this.announcements[Number(postButton.dataset.announcementOpen)]);
      });
      const announcementBanner = document.querySelector('.customer-announcement-banner');
      announcementBanner.addEventListener('mouseenter', () => this.pauseAnnouncementRotation());
      announcementBanner.addEventListener('mouseleave', () => this.scheduleAnnouncementRotation());
      announcementBanner.addEventListener('focusin', () => this.pauseAnnouncementRotation());
      announcementBanner.addEventListener('focusout', event => {
        if (!announcementBanner.contains(event.relatedTarget)) this.scheduleAnnouncementRotation();
      });
      document.getElementById('customer-announcement-dialog').addEventListener('click', event => {
        if (event.target.closest('[data-announcement-close]')) {
          document.getElementById('customer-announcement-dialog').close();
        }
      });
      document.getElementById('customer-card-full').onclick = () => {
        document.getElementById('customer-card-dialog').showModal();
      };
      document.getElementById('customer-card-dialog').addEventListener('click', event => {
        if (event.target.closest('[data-card-close]')) {
          document.getElementById('customer-card-dialog').close();
        }
      });
      this.wireMembershipCard();
      document.getElementById('customer-refresh').onclick = () => this.load();
      document.getElementById('customer-link-form').addEventListener('submit', e => this.claim(e));
      document.getElementById('customer-profile-form').addEventListener('submit', e => this.saveProfile(e));
      document.getElementById('customer-profile-photo-upload').onclick = () => this.uploadProfilePhoto();
      document.querySelectorAll('[data-customer-view]').forEach(button => {
        button.onclick = () => this.showView(button.dataset.customerView);
      });
    }

    const linked = Boolean(Auth.profile?.memberId);
    document.getElementById('customer-link-panel').style.display = linked ? 'none' : '';
    document.getElementById('customer-dashboard').style.display = linked ? '' : 'none';
    document.getElementById('customer-account-name').textContent = Auth.profile?.name || Auth.currentUser?.email || '';
    if (linked) return this.load();
  },

  showView(view) {
    document.querySelectorAll('.customer-view').forEach(section =>
      section.classList.toggle('active', section.id === 'customer-view-' + view));
    document.querySelectorAll('[data-customer-view]').forEach(button => {
      const active = button.dataset.customerView === view;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  },

  setTheme(theme) {
    this.theme = theme === 'light' ? 'light' : 'dark';
    const app = document.getElementById('customer-app');
    const toggle = document.getElementById('customer-theme-toggle');
    app.classList.toggle('customer-light', this.theme === 'light');
    toggle.setAttribute('aria-label', `Switch to ${this.theme === 'light' ? 'dark' : 'light'} mode`);
    toggle.setAttribute('title', `Switch to ${this.theme === 'light' ? 'dark' : 'light'} mode`);
    toggle.setAttribute('aria-pressed', String(this.theme === 'light'));
  },

  toggleTheme() {
    const theme = this.theme === 'light' ? 'dark' : 'light';
    localStorage.setItem('customerTheme', theme);
    this.setTheme(theme);
  },

  togglePoints() {
    this.pointsVisible = !this.pointsVisible;
    this.renderPointsBalance();
  },

  async claim(event) {
    event.preventDefault();
    if (this.linking) return;
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const error = document.getElementById('customer-link-error');
    error.textContent = '';
    button.disabled = true;
    this.linking = true;
    try {
      const member = await DB.claimCustomerMember(
        document.getElementById('customer-member-id').value,
        Auth.currentUser,
      );
      Auth.profile.memberId = member.memberId;
      Auth.profile.name = member.fullName;
      document.getElementById('customer-link-panel').style.display = 'none';
      document.getElementById('customer-dashboard').style.display = '';
      document.getElementById('customer-account-name').textContent = member.fullName;
      await this.load();
    } catch (err) {
      console.error('Customer membership connection failed', err);
      error.textContent = err.code === 'permission-denied' || err.code === 'not-found'
        ? 'That member ID could not be connected. Check the ID and make sure this verified email matches the one on your membership.'
        : (err.message || 'Could not connect your membership. Please try again.');
    } finally {
      button.disabled = false;
      this.linking = false;
    }
  },

  async load() {
    const memberId = Auth.profile?.memberId;
    if (!memberId) return;
    try {
      const [member, transactions, installments, announcements] = await Promise.all([
        DB.getMember(memberId),
        DB.listTransactions({ memberId, limit: 500 }),
        DB.Installments.listByCustomer(memberId),
        DB.listCustomerAnnouncements(),
      ]);
      if (!member || member.customerUid !== Auth.currentUser.uid) {
        throw new Error('Your membership link is no longer available. Please sign in again or contact De Rhymes staff.');
      }
      this.member = member;
      this.transactions = transactions;
      this.installments = installments;
      this.announcements = announcements;
      this.render();
      this.loadProfilePhoto();
    } catch (err) {
      console.error('Customer account data could not be loaded', err);
      Utils.toast(err.message || 'Could not refresh your account', 'error');
    }
  },

  render() {
    const m = this.member;
    document.getElementById('customer-name').textContent = m.fullName || 'Member';
    document.getElementById('customer-account-name').textContent = m.fullName || '';
    document.getElementById('customer-member-sub').textContent =
      `${m.memberId} · ${m.className || 'Standard'} member`;
    const cardName = m.fullName || '';
    const cardId = `${m.memberId} · ${m.className || 'Standard'}`;
    const cardClass = (m.className || 'Standard').toUpperCase();
    document.getElementById('customer-card-name').textContent = cardName;
    document.getElementById('customer-card-id').textContent = cardId;
    document.getElementById('customer-card-class').textContent = cardClass;
    document.getElementById('customer-full-card-name').textContent = cardName;
    document.getElementById('customer-full-card-id').textContent = cardId;
    document.getElementById('customer-full-card-class').textContent = cardClass;
    document.getElementById('customer-card-back-name').textContent = m.fullName || '';
    document.getElementById('customer-card-back-id').textContent = m.memberId || '';
    document.getElementById('customer-card-back-class').textContent = `${m.className || 'Standard'} member`;
    document.getElementById('customer-stats').innerHTML = `
      <div class="stat customer-points-stat">
        <div class="customer-points-heading">
          <div class="stat-label">Available points</div>
          <button type="button" class="customer-points-toggle" id="customer-points-toggle" aria-label="Hide available points" aria-pressed="false">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path class="eye-shape" d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle class="eye-shape" cx="12" cy="12" r="3"/><path class="eye-slash" d="m3 3 18 18"/></svg>
          </button>
        </div>
        <div class="stat-value" id="customer-points-value"></div>
        <div class="stat-sub">Your current loyalty balance</div>
      </div>`;
    this.renderPointsBalance();

    const code = m.qrValue || m.memberId;
    Codes.renderQR(document.getElementById('customer-qr'), code);
    Codes.renderBarcode(document.getElementById('customer-barcode'), m.barcodeValue || code);
    Codes.renderQR(document.getElementById('customer-full-qr'), code);
    Codes.renderBarcode(document.getElementById('customer-full-barcode'), m.barcodeValue || code);
    this.renderInstallments();
    this.renderTransactions();
    this.renderAnnouncements();
    this.renderProfile();
  },

  renderPointsBalance() {
    const value = document.getElementById('customer-points-value');
    const toggle = document.getElementById('customer-points-toggle');
    if (!value || !toggle) return;
    value.textContent = this.pointsVisible ? Utils.formatPoints(this.member.points) : '••••';
    toggle.setAttribute('aria-label', `${this.pointsVisible ? 'Hide' : 'Show'} available points`);
    toggle.setAttribute('aria-pressed', String(!this.pointsVisible));
    toggle.classList.toggle('is-hidden', !this.pointsVisible);
  },

  renderProfile() {
    const member = this.member;
    document.getElementById('customer-profile-name').value = member.fullName || '';
    document.getElementById('customer-profile-phone').value = member.phone || '';
    document.getElementById('customer-profile-email').value = member.email || Auth.currentUser.email || '';
    document.getElementById('customer-profile-dob').value = member.dob || '';
    document.getElementById('customer-profile-address').value = member.address || '';
    document.getElementById('customer-profile-gender').value = member.gender || '';
    document.getElementById('customer-profile-class').value = member.className || 'Standard';
  },

  async loadProfilePhoto() {
    try {
      const imageData = await DB.getCustomerProfilePhoto(this.member.memberId, Auth.currentUser);
      this.displayProfilePhoto(imageData);
    } catch (err) {
      console.error('Customer profile picture could not be loaded', err);
      this.displayProfilePhoto(null);
      Utils.toast('Your profile picture could not be loaded.', 'error');
    }
  },

  displayProfilePhoto(imageData) {
    const image = document.getElementById('customer-profile-photo');
    const placeholder = document.getElementById('customer-profile-photo-placeholder');
    if (!imageData) {
      image.removeAttribute('src');
      image.style.display = 'none';
      placeholder.style.display = '';
      return;
    }
    image.src = imageData;
    image.style.display = '';
    placeholder.style.display = 'none';
  },

  async saveProfile(event) {
    event.preventDefault();
    if (this.savingProfile) return;
    const status = document.getElementById('customer-profile-status');
    const button = event.currentTarget.querySelector('button[type="submit"]');
    status.textContent = '';
    this.savingProfile = true;
    button.disabled = true;
    try {
      const patch = {
        fullName: document.getElementById('customer-profile-name').value.trim(),
        phone: document.getElementById('customer-profile-phone').value.trim(),
        dob: document.getElementById('customer-profile-dob').value,
        address: document.getElementById('customer-profile-address').value.trim(),
        gender: document.getElementById('customer-profile-gender').value,
      };
      await DB.updateCustomerProfile(this.member.memberId, Auth.currentUser, patch);
      this.member = { ...this.member, ...patch };
      Auth.profile.name = patch.fullName;
      this.render();
      Utils.toast('Profile updated.', 'success');
    } catch (err) {
      console.error('Customer profile could not be saved', err);
      status.textContent = err.message || 'Could not save your profile. Please try again.';
      status.className = 'hint error-text';
    } finally {
      this.savingProfile = false;
      button.disabled = false;
    }
  },

  async uploadProfilePhoto() {
    const input = document.getElementById('customer-profile-photo-input');
    const button = document.getElementById('customer-profile-photo-upload');
    const status = document.getElementById('customer-profile-photo-status');
    const file = input.files[0];
    status.textContent = '';
    if (!file) {
      status.textContent = 'Choose a picture first.';
      return;
    }
    button.disabled = true;
    try {
      const imageData = await this.prepareProfilePhoto(file);
      await DB.uploadCustomerProfilePhoto(this.member.memberId, Auth.currentUser, imageData);
      this.displayProfilePhoto(imageData);
      input.value = '';
      status.textContent = 'Picture uploaded.';
      status.className = 'hint positive-text';
    } catch (err) {
      console.error('Customer profile picture could not be uploaded', err);
      status.textContent = err.message || 'Could not upload your picture. Please try again.';
      status.className = 'hint error-text';
    } finally {
      button.disabled = false;
    }
  },

  async prepareProfilePhoto(file) {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!file || !allowedTypes.includes(file.type) || file.size <= 0 || file.size > 5 * 1024 * 1024) {
      throw new Error('Choose a JPG, PNG, or WebP picture no larger than 5 MB.');
    }
    if (typeof createImageBitmap !== 'function') {
      throw new Error('This browser cannot resize pictures for upload. Try a newer browser.');
    }

    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch (err) {
      throw new Error('This picture could not be opened. Choose a JPG, PNG, or WebP image.');
    }

    try {
      let scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
      const qualities = [0.82, 0.72, 0.62, 0.52, 0.42];
      for (let resizeAttempt = 0; resizeAttempt < 5; resizeAttempt += 1) {
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Could not prepare this picture. Please try another image.');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, width, height);
        context.drawImage(bitmap, 0, 0, width, height);

        for (const quality of qualities) {
          const imageData = canvas.toDataURL('image/jpeg', quality);
          if (imageData.length <= DB.profilePhotoDataUrlMaxLength) return imageData;
        }
        scale *= 0.8;
      }
    } finally {
      bitmap.close();
    }
    throw new Error('This picture is too detailed to save. Choose a simpler image.');
  },

  renderInstallments() {
    const host = document.getElementById('customer-installments');
    if (!this.installments.length) {
      host.innerHTML = '<div class="panel empty-state">There are no installment plans on your account yet.</div>';
      return;
    }
    host.innerHTML = this.installments.map(inst => {
      const status = Utils.installmentDisplayStatus(inst);
      const paid = Number(inst.totalPaid) || 0;
      const total = Number(inst.totalPrice) || 0;
      const nextDue = inst.nextPaymentDate
        ? new Date(inst.nextPaymentDate + 'T00:00:00').toLocaleDateString('en-NG', { year: 'numeric', month: 'short', day: 'numeric' })
        : 'No upcoming payment';
      return `<article class="panel customer-installment">
        <div class="customer-installment-head"><div><h3>${Utils.escapeHtml(inst.productName || 'Installment plan')}</h3><span class="hint">${Utils.escapeHtml(inst.installmentId || '')}</span></div>${Utils.installmentStatusPill(status)}</div>
        <div class="customer-installment-amounts"><span>Paid <b>${Utils.formatNaira(paid)}</b></span><span>Balance <b>${Utils.formatNaira(inst.outstandingBalance)}</b></span></div>
        <div class="progress-track"><div class="progress-fill" style="width:${total > 0 ? Math.min(100, Math.max(0, paid / total * 100)) : 0}%;"></div></div>
        <div class="customer-installment-foot"><span>${Utils.formatNaira(paid)} of ${Utils.formatNaira(total)}</span><span>Next due: ${Utils.escapeHtml(nextDue)}</span></div>
      </article>`;
    }).join('');
  },

  renderTransactions() {
    const tbody = document.getElementById('customer-transactions');
    if (!this.transactions.length) {
      tbody.innerHTML = '<tr><td colspan="5"><div class="empty-state">No transactions yet.</div></td></tr>';
      return;
    }
    tbody.innerHTML = this.transactions.map(tx => {
      const amount = tx.purchaseAmount != null ? tx.purchaseAmount : tx.cashValue;
      const date = tx.date ? Utils.formatDate(tx.date) : 'Processing';
      const points = Number(tx.finalPoints) || 0;
      const balance = tx.newBalance != null ? Utils.formatPoints(tx.newBalance) : '—';
      return `<tr>
        <td>${Utils.escapeHtml(date)}</td>
        <td>${Utils.escapeHtml(tx.adjustmentType || tx.type || 'Activity')}</td>
        <td class="num">${amount == null ? '—' : Utils.formatNaira(amount)}</td>
        <td class="num">${tx.finalPoints == null ? '—' : (points > 0 ? '+' : '') + Utils.formatPoints(points)}</td>
        <td class="num">${balance}</td>
      </tr>`;
    }).join('');
  },

  announcementCard(post) {
    return `<article class="customer-announcement">
      <p class="customer-announcement-date">${Utils.escapeHtml(Utils.formatDate(post.createdAt))}</p>
      <h3>${Utils.escapeHtml(post.title)}</h3>
      <p>${Utils.escapeHtml(post.body).replace(/\n/g, '<br>')}</p>
      <div class="announcement-attachments">${Utils.renderAnnouncementAttachments(post.attachments)}</div>
      ${Utils.announcementQrMarkup(post.qrContent)}
    </article>`;
  },

  moveAnnouncement(direction) {
    if (!this.announcements?.length) return;
    this.announcementIndex =
      (this.announcementIndex + direction + this.announcements.length) % this.announcements.length;
    this.renderAnnouncementPreview();
    this.scheduleAnnouncementRotation();
  },

  pauseAnnouncementRotation() {
    clearInterval(this.announcementTimer);
    this.announcementTimer = null;
  },

  scheduleAnnouncementRotation() {
    this.pauseAnnouncementRotation();
    const banner = document.querySelector('.customer-announcement-banner');
    if (!this.announcements || this.announcements.length < 2 ||
        banner.matches(':hover') || banner.contains(document.activeElement)) return;
    this.announcementTimer = setInterval(() => {
      this.announcementIndex = (this.announcementIndex + 1) % this.announcements.length;
      this.renderAnnouncementPreview();
    }, 5000);
  },

  renderAnnouncementPreview() {
    const preview = document.getElementById('customer-announcement-preview');
    const controls = document.getElementById('customer-announcement-controls');
    const posts = this.announcements;
    if (!posts.length) {
      preview.innerHTML = '<div class="empty-state">There are no announcements yet.</div>';
      controls.innerHTML = '';
      this.announcementIndex = 0;
      this.pauseAnnouncementRotation();
      return;
    }

    this.announcementIndex %= posts.length;
    const post = posts[this.announcementIndex];
    const summary = String(post.body || '').replace(/\s+/g, ' ').trim();
    preview.innerHTML = `<button type="button" class="customer-announcement-slide" data-announcement-open="${this.announcementIndex}" aria-label="Read announcement: ${Utils.escapeHtml(post.title)}">
      <span class="customer-announcement-date">${Utils.escapeHtml(Utils.formatDate(post.createdAt))}</span>
      <span class="customer-announcement-slide-title">${Utils.escapeHtml(post.title)}</span>
      <span class="customer-announcement-slide-summary">${Utils.escapeHtml(summary || 'Open this announcement to read the full post.')}</span>
      <span class="customer-announcement-read-more">Read full announcement <span aria-hidden="true">→</span></span>
    </button>`;
    controls.innerHTML = posts.length > 1 ? `<button type="button" class="customer-announcement-nav" data-announcement-action="previous" aria-label="Previous announcement"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>
      <span aria-live="polite">${this.announcementIndex + 1} / ${posts.length}</span>
      <button type="button" class="customer-announcement-nav" data-announcement-action="next" aria-label="Next announcement"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button>` : '';
    this.scheduleAnnouncementRotation();
  },

  wireMembershipCard() {
    const stage = document.getElementById('customer-card-stage');
    const card = document.getElementById('customer-interactive-card');
    const flipButton = document.getElementById('customer-card-flip');
    let dragging = false;
    let dragStart = null;

    const renderTransform = () => {
      const tiltX = this.cardRotation.x;
      const tiltY = this.cardRotation.y + (this.cardFlipped ? 180 : 0);
      card.style.transform = `rotateX(${tiltX}deg) rotateY(${tiltY}deg)`;
    };
    const updatePointerTilt = event => {
      const bounds = stage.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width;
      const y = (event.clientY - bounds.top) / bounds.height;
      this.cardRotation = {
        x: (0.5 - y) * 24,
        y: (x - 0.5) * 30,
      };
      renderTransform();
    };
    const resetTilt = () => {
      this.cardRotation = { x: 0, y: 0 };
      renderTransform();
    };

    stage.addEventListener('pointerdown', event => {
      dragging = true;
      dragStart = { x: event.clientX, y: event.clientY, rotation: { ...this.cardRotation } };
      stage.setPointerCapture(event.pointerId);
    });
    stage.addEventListener('pointermove', event => {
      if (dragging && dragStart) {
        this.cardRotation = {
          x: dragStart.rotation.x - (event.clientY - dragStart.y) * 0.45,
          y: dragStart.rotation.y + (event.clientX - dragStart.x) * 0.45,
        };
        renderTransform();
      } else if (event.pointerType === 'mouse') {
        updatePointerTilt(event);
      }
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      dragStart = null;
    };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    stage.addEventListener('keydown', event => {
      if (event.key === 'ArrowLeft') this.cardRotation.y = Math.max(-45, this.cardRotation.y - 10);
      else if (event.key === 'ArrowRight') this.cardRotation.y = Math.min(45, this.cardRotation.y + 10);
      else if (event.key === 'ArrowUp') this.cardRotation.x = Math.min(35, this.cardRotation.x + 10);
      else if (event.key === 'ArrowDown') this.cardRotation.x = Math.max(-35, this.cardRotation.x - 10);
      else return;
      event.preventDefault();
      renderTransform();
    });
    flipButton.addEventListener('click', () => {
      this.cardFlipped = !this.cardFlipped;
      flipButton.setAttribute('aria-pressed', String(this.cardFlipped));
      flipButton.textContent = this.cardFlipped ? 'Show card front' : 'Show card back';
      renderTransform();
    });
  },

  async openAnnouncement(post) {
    if (!post) return;
    const dialog = document.getElementById('customer-announcement-dialog');
    const detail = document.getElementById('customer-announcement-detail');
    detail.innerHTML = this.announcementCard(post);
    dialog.showModal();
    await Utils.renderAnnouncementQrCodes(detail);
  },

  renderAnnouncements() {
    const posts = this.announcements;
    const empty = '<div class="empty-state">There are no announcements yet.</div>';
    const fullList = document.getElementById('customer-announcements');
    this.renderAnnouncementPreview();
    fullList.innerHTML =
      posts.length ? posts.map(post => this.announcementCard(post)).join('') : empty;
    Utils.renderAnnouncementQrCodes(fullList);
  },
};

window.Customer = Customer;
