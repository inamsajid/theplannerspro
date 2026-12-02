'use strict';

document.addEventListener('DOMContentLoaded', () => {
  // Optional Cloudflare Turnstile Site Key: paste your public site key here to activate widget
  const TURNSTILE_SITE_KEY = '';

  const header = document.getElementById('siteHeader');
  const progressBar = document.getElementById('scrollProgress');
  const menuToggle = document.getElementById('menuToggle');
  const mobileDrawer = document.getElementById('mobileDrawer');
  const parallaxBand = document.getElementById('parallaxStatBand');
  const parallaxBg = document.getElementById('statParallaxBg');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 1. Obfuscated mailto links & copy button assembly (prevents raw static scraper harvesting)
  const assembleEmailAddress = (el) => {
    const user = el?.dataset?.user;
    const domain = el?.dataset?.domain;
    return user && domain ? `${user}@${domain}` : '';
  };

  document.querySelectorAll('.obf-email').forEach((link) => {
    const email = assembleEmailAddress(link);
    if (!email) return;
    const subject = link.dataset.subject ? `?subject=${encodeURIComponent(link.dataset.subject)}` : '';
    link.setAttribute('href', `mailto:${email}${subject}`);
    const labelSpan = link.querySelector('.obf-email-text');
    if (labelSpan) {
      labelSpan.textContent = email;
    }
  });

  // 2. Scroll progress bar, header state & smooth parallax for emerald band
  let ticking = false;
  const updateParallax = () => {
    if (!parallaxBand || !parallaxBg || reduceMotion) return;
    const rect = parallaxBand.getBoundingClientRect();
    const viewH = window.innerHeight;
    if (rect.bottom >= 0 && rect.top <= viewH) {
      const progress = (viewH / 2 - (rect.top + rect.height / 2)) / viewH;
      const shift = Math.max(-52, Math.min(52, progress * 100));
      parallaxBg.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`;
    }
  };

  const onScroll = () => {
    const scrollY = window.scrollY;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    if (progressBar && maxScroll > 0) {
      progressBar.style.width = `${Math.min(100, (scrollY / maxScroll) * 100)}%`;
    }
    if (header && !document.body.classList.contains('legal-page')) {
      header.classList.toggle('is-scrolled', scrollY > 24);
    }
    if (!ticking) {
      window.requestAnimationFrame(() => {
        updateParallax();
        ticking = false;
      });
      ticking = true;
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  updateParallax();

  // 3. Accessible mobile navigation drawer (Escape closes & restores focus)
  if (menuToggle && mobileDrawer) {
    const setDrawerState = (open, returnFocus = false) => {
      menuToggle.setAttribute('aria-expanded', String(open));
      mobileDrawer.setAttribute('aria-hidden', String(!open));
      mobileDrawer.classList.toggle('is-open', open);
      if (!open && returnFocus) menuToggle.focus();
    };

    menuToggle.addEventListener('click', () => {
      const nextOpen = menuToggle.getAttribute('aria-expanded') !== 'true';
      setDrawerState(nextOpen, false);
    });

    mobileDrawer.querySelectorAll('a').forEach((a) => {
      a.addEventListener('click', () => setDrawerState(false, false));
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && mobileDrawer.classList.contains('is-open')) {
        setDrawerState(false, true);
      }
    });
  }

  // 4. IntersectionObserver staggered reveals & SVG process ring animations
  const revealNodes = document.querySelectorAll('[data-reveal]');
  revealNodes.forEach((node) => {
    if (node.dataset.delay) {
      node.style.setProperty('--delay', node.dataset.delay);
    }
  });

  const ringsGrid = document.getElementById('processRings');
  const revealTargets = [...revealNodes, ringsGrid].filter(Boolean);

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          if (entry.target === ringsGrid) {
            entry.target.classList.add('is-animated');
          } else {
            entry.target.classList.add('is-visible');
          }
          io.unobserve(entry.target);
        });
      },
      { threshold: 0.14, rootMargin: '0px 0px -30px 0px' }
    );
    revealTargets.forEach((el) => io.observe(el));
  } else {
    revealTargets.forEach((el) => el.classList.add('is-visible', 'is-animated'));
  }

  // 5. Active nav highlight on scroll (main landing page)
  const navLinks = Array.from(document.querySelectorAll('.desktop-nav .nav-link'));
  const sectionPairs = navLinks
    .map((l) => {
      const href = l.getAttribute('href') || '';
      return href.startsWith('#') ? { link: l, sec: document.querySelector(href) } : null;
    })
    .filter((p) => p && p.sec);

  if ('IntersectionObserver' in window && sectionPairs.length) {
    const navObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const id = `#${entry.target.id}`;
          navLinks.forEach((l) => l.classList.toggle('is-active', l.getAttribute('href') === id));
        });
      },
      { rootMargin: '-35% 0px -55% 0px' }
    );
    sectionPairs.forEach((p) => navObserver.observe(p.sec));
  }

  // 6. Accessible FAQ Accordion
  const faqItems = document.querySelectorAll('.faq-item');
  faqItems.forEach((item) => {
    const btn = item.querySelector('.faq-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const isOpen = item.classList.contains('is-open');
      faqItems.forEach((other) => {
        other.classList.remove('is-open');
        other.querySelector('.faq-btn')?.setAttribute('aria-expanded', 'false');
      });
      if (!isOpen) {
        item.classList.add('is-open');
        btn.setAttribute('aria-expanded', 'true');
      }
    });
  });

  // 7. Pricing & Solution buttons -> scroll, auto-select service, highlight & focus first input
  const serviceSelect = document.getElementById('service');
  const contactSection = document.getElementById('contact');
  let highlightTimer = null;

  const pickService = (value) => {
    if (serviceSelect && value) {
      serviceSelect.value = value;
      serviceSelect.classList.remove('is-invalid', 'is-highlighted');
      serviceSelect.setAttribute('aria-invalid', 'false');
      const errService = document.getElementById('err-service');
      if (errService) errService.textContent = '';

      void serviceSelect.offsetWidth;
      serviceSelect.classList.add('is-highlighted');
      if (highlightTimer) clearTimeout(highlightTimer);
      highlightTimer = setTimeout(() => serviceSelect.classList.remove('is-highlighted'), 1600);
    }

    if (contactSection) {
      contactSection.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
      setTimeout(() => document.getElementById('name')?.focus({ preventScroll: true }), 450);
    }
  };

  document.querySelectorAll('.tier-select-btn').forEach((btn) => {
    btn.addEventListener('click', () => pickService(btn.dataset.package));
  });
  document.querySelectorAll('[data-footer-pkg]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      pickService(a.dataset.footerPkg);
    });
  });

  // 8. Interactive Work Concepts Before / After Comparison Modal
  const CONCEPT_DATA = {
    'concept-1': {
      category: 'CONCEPT 01 · FULL BUSINESS REDESIGN',
      title: 'Clear Service Hierarchy & Friction-Free Quotes',
      image: '/assets/images/work-concept-1.jpg',
      alt: 'Laptop displaying redesigned local business homepage layout',
      package: 'Full Website Redesign',
      after: {
        badge: 'AFTER REDESIGN',
        summary: 'Clean above-the-fold positioning states exactly what you do, pairs concise proof blocks with transparent packages, and routes visitors straight to an upfront quote.',
        points: [
          'Single high-contrast H1 and clear service summary above the fold',
          'Predictable 2–3 step quote flow with zero dead-end navigation',
          'Accessible contrast ratios, clean heading hierarchy, and schema markup',
          'Staging-first rollout preserving URLs and 301 redirects',
        ],
      },
      before: {
        badge: 'BEFORE (COMMON FRICTION)',
        summary: 'Dated multi-purpose WordPress sites often bury core offers beneath oversized stock sliders, weak typography contrast, and slow bloated builder scripts.',
        points: [
          'Generic hero sliders pushing service offers below the fold',
          'Cramped navigation menus and broken mobile spacing on phones',
          'No clear turnaround, scope, or starting pricing expectations',
          'Uncached legacy plugins slowing Largest Contentful Paint (LCP)',
        ],
      },
    },
    'concept-2': {
      category: 'CONCEPT 02 · CONVERSION LANDING PAGE',
      title: 'Focused Offer Landing Page',
      image: '/assets/images/work-concept-2.jpg',
      alt: 'Laptop on oak table displaying conversion landing page structure',
      package: 'Landing Page',
      after: {
        badge: 'AFTER REDESIGN',
        summary: 'Built around a single campaign goal: matches search or ad intent immediately, answers top objections near pricing, and offers quick form + email/WhatsApp paths.',
        points: [
          'Message-matched headline paired with scannable benefit bullets',
          'Direct package pre-selection auto-filling the quote form',
          'Inline form validation preventing lost leads on typos',
          'Lightweight HTML/CSS or Elementor layout tuned for Core Web Vitals',
        ],
      },
      before: {
        badge: 'BEFORE (COMMON FRICTION)',
        summary: 'Sending paid or organic prospects to a crowded general homepage forces visitors to hunt for pricing and usually drops enquiry conversions.',
        points: [
          'Competing top-bar links pulling traffic away from the offer',
          'Wall-of-text paragraphs with zero visual proof hierarchy',
          'Contact page hidden multiple clicks away with generic labels',
          'Slow mobile loads causing visitors to bounce before interacting',
        ],
      },
    },
    'concept-3': {
      category: 'CONCEPT 03 · MODIFICATIONS & MOBILE POLISH',
      title: 'Mobile & Existing Site Upgrade',
      image: '/assets/images/work-concept-3.jpg',
      alt: 'Smartphone and tablet showing responsive WordPress layout refinements',
      package: 'Site Modifications / New Sections',
      after: {
        badge: 'AFTER REDESIGN',
        summary: 'Upgrades existing Elementor, Divi, Gutenberg, or theme layouts so every section stacks cleanly on phones and tablets—without paying for an unnecessary full rebuild.',
        points: [
          'Fluid grids replacing rigid widths across 390px to 1440px+',
          'Keyboard-accessible mobile navigation drawer with clean close behavior',
          'Targeted CSS cleanup eliminating horizontal page overflow',
          '24–48 hour turnaround on isolated staging before going live',
        ],
      },
      before: {
        badge: 'BEFORE (COMMON FRICTION)',
        summary: 'Desktop-only edits often leave mobile visitors zooming sideways on overflowing multi-column sections, overlapping buttons, and unreadable tiny fonts.',
        points: [
          'Horizontal scrolling triggered by uncontained grids or fixed widths',
          'Overlapping sticky headers hiding form inputs on smartphones',
          'Tap targets too close together on touch screens',
          'Inconsistent padding between desktop builder modules and mobile views',
        ],
      },
    },
  };

  const conceptModal = document.getElementById('conceptModal');
  if (conceptModal) {
    const dialog = conceptModal.querySelector('.concept-modal-dialog');
    const closeX = document.getElementById('closeConceptModal');
    const closeBtn = document.getElementById('modalCloseBtn');
    const tabAfter = document.getElementById('tabAfter');
    const tabBefore = document.getElementById('tabBefore');
    const modalCategory = document.getElementById('modalCategory');
    const modalTitle = document.getElementById('modalTitle');
    const modalImage = document.getElementById('modalImage');
    const modalViewBadge = document.getElementById('modalViewBadge');
    const modalSummary = document.getElementById('modalSummary');
    const modalPoints = document.getElementById('modalPoints');
    const modalSelectService = document.getElementById('modalSelectService');

    let activeConceptId = 'concept-1';
    let activeView = 'after';
    let lastTriggerEl = null;

    const renderModalView = () => {
      const item = CONCEPT_DATA[activeConceptId];
      if (!item) return;
      const view = item[activeView] || item.after;

      modalCategory.textContent = item.category;
      modalTitle.textContent = item.title;
      modalImage.src = item.image;
      modalImage.alt = item.alt;
      modalViewBadge.textContent = view.badge;
      modalViewBadge.classList.toggle('is-before', activeView === 'before');
      modalSummary.textContent = view.summary;

      modalPoints.textContent = '';
      view.points.forEach((pt) => {
        const li = document.createElement('li');
        li.textContent = pt;
        modalPoints.appendChild(li);
      });

      const isAfter = activeView === 'after';
      tabAfter?.classList.toggle('is-active', isAfter);
      tabAfter?.setAttribute('aria-pressed', String(isAfter));
      tabBefore?.classList.toggle('is-active', !isAfter);
      tabBefore?.setAttribute('aria-pressed', String(!isAfter));
    };

    const closeModal = () => {
      conceptModal.hidden = true;
      document.body.style.overflow = '';
      if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
        lastTriggerEl.focus();
      }
      lastTriggerEl = null;
    };

    const openModal = (conceptId, triggerEl) => {
      if (!CONCEPT_DATA[conceptId]) return;
      activeConceptId = conceptId;
      activeView = 'after';
      lastTriggerEl = triggerEl || document.activeElement;
      renderModalView();
      conceptModal.hidden = false;
      document.body.style.overflow = 'hidden';
      closeX?.focus();
    };

    document.querySelectorAll('.concept-preview-btn').forEach((btn) => {
      btn.addEventListener('click', () => openModal(btn.dataset.concept, btn));
    });

    tabAfter?.addEventListener('click', () => {
      activeView = 'after';
      renderModalView();
    });
    tabBefore?.addEventListener('click', () => {
      activeView = 'before';
      renderModalView();
    });

    closeX?.addEventListener('click', closeModal);
    closeBtn?.addEventListener('click', closeModal);
    conceptModal.addEventListener('click', (e) => {
      if (e.target === conceptModal) closeModal();
    });

    modalSelectService?.addEventListener('click', () => {
      const pkg = CONCEPT_DATA[activeConceptId]?.package || '';
      closeModal();
      pickService(pkg);
    });

    document.addEventListener('keydown', (e) => {
      if (conceptModal.hidden) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeModal();
        return;
      }
      if (e.key === 'Tab' && dialog) {
        const focusables = Array.from(
          dialog.querySelectorAll('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }

  // 9. Copy email button (using assembled email)
  const copyBtn = document.getElementById('copyEmailBtn');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const email = assembleEmailAddress(copyBtn);
      if (!email) return;
      try {
        await navigator.clipboard.writeText(email);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => { copyBtn.textContent = 'Copy email'; }, 1800);
      } catch {
        window.location.href = `mailto:${email}`;
      }
    });
  }

  // 10. Optional Budget & Timeline Quick-Select Pills
  document.querySelectorAll('.choice-pills[data-pill-target]').forEach((group) => {
    const hiddenInput = document.getElementById(group.dataset.pillTarget);
    const pills = Array.from(group.querySelectorAll('.choice-pill'));
    pills.forEach((pill) => {
      pill.addEventListener('click', () => {
        const alreadySelected = pill.classList.contains('is-selected');
        pills.forEach((p) => {
          p.classList.remove('is-selected');
          p.setAttribute('aria-pressed', 'false');
        });
        if (alreadySelected) {
          if (hiddenInput) hiddenInput.value = '';
        } else {
          pill.classList.add('is-selected');
          pill.setAttribute('aria-pressed', 'true');
          if (hiddenInput) hiddenInput.value = pill.dataset.value || '';
        }
      });
    });
  });

  // 11. Foolproof Quote Form (Honeypot, Optional Turnstile Hook, Strict Validation, Brevo Worker POST)
  const form = document.getElementById('enquiryForm');
  const formStatus = document.getElementById('formStatus');
  if (form && formStatus) {
    const businessEmail = ['info', 'theplannerspro.com'].join('@');
    const emailRegex = /^[^\s@<>()[\]\\,;:\"]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;
    const loadedAt = Date.now();
    const submitBtn = document.getElementById('submitBtn');
    const submitLabel = submitBtn?.querySelector('.btn-label') || submitBtn;
    const defaultBtnText = submitLabel?.textContent || 'Send Project Enquiry';
    const msgHint = document.getElementById('msgCharHint');
    const fieldIds = ['name', 'email', 'website', 'service', 'message'];
    const turnstileWrapper = document.getElementById('turnstileWrapper');
    const errTurnstile = document.getElementById('err-turnstile');

    let turnstileWidgetId = null;
    let turnstileToken = '';

    // Dynamically initialize explicit Turnstile widget only when a real site key is configured
    if (TURNSTILE_SITE_KEY && turnstileWrapper) {
      turnstileWrapper.hidden = false;
      window.onTurnstileWidgetLoad = () => {
        if (window.turnstile && !turnstileWidgetId) {
          turnstileWidgetId = window.turnstile.render('#turnstileWidget', {
            sitekey: TURNSTILE_SITE_KEY,
            theme: 'light',
            callback: (token) => {
              turnstileToken = token;
              if (errTurnstile) errTurnstile.textContent = '';
            },
            'expired-callback': () => {
              turnstileToken = '';
            },
            'error-callback': () => {
              turnstileToken = '';
            },
          });
        }
      };
      const tsScript = document.createElement('script');
      tsScript.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileWidgetLoad';
      tsScript.async = true;
      tsScript.defer = true;
      document.head.appendChild(tsScript);
    }

    const setFieldError = (id, msg) => {
      const input = document.getElementById(id);
      const err = document.getElementById(`err-${id}`);
      if (err) err.textContent = msg;
      if (input) {
        input.classList.toggle('is-invalid', Boolean(msg));
        input.setAttribute('aria-invalid', msg ? 'true' : 'false');
      }
    };

    const setLoadingState = (loading) => {
      form.setAttribute('aria-busy', loading ? 'true' : 'false');
      if (submitBtn) {
        submitBtn.disabled = loading;
        submitBtn.classList.toggle('is-loading', loading);
      }
      if (submitLabel) {
        submitLabel.textContent = loading ? 'Sending...' : defaultBtnText;
      }
    };

    const showStatusError = (message, mailtoFallback = '') => {
      formStatus.className = 'form-status is-error';
      formStatus.textContent = message;
      if (mailtoFallback) {
        formStatus.appendChild(document.createTextNode(' Your entered details are preserved — try again or email '));
        const link = document.createElement('a');
        link.href = mailtoFallback;
        link.textContent = businessEmail;
        formStatus.appendChild(link);

        const copyInlineBtn = document.createElement('button');
        copyInlineBtn.type = 'button';
        copyInlineBtn.className = 'inline-copy-btn';
        copyInlineBtn.textContent = 'Copy email';
        copyInlineBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(businessEmail);
            copyInlineBtn.textContent = 'Copied!';
            setTimeout(() => { copyInlineBtn.textContent = 'Copy email'; }, 1800);
          } catch {
            window.location.href = mailtoFallback;
          }
        });
        formStatus.appendChild(copyInlineBtn);
      }
    };

    const normalizeUrl = (raw) => {
      const val = raw.trim();
      if (!val) return '';
      return /^https?:\/\//i.test(val) ? val : `https://${val}`;
    };

    const isValidUrl = (val) => {
      if (!val) return true;
      try {
        const parsed = new URL(val);
        return ['http:', 'https:'].includes(parsed.protocol) && parsed.hostname.includes('.');
      } catch {
        return false;
      }
    };

    fieldIds.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const evt = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        setFieldError(id, '');
        if (id === 'message' && msgHint) {
          const len = el.value.trim().length;
          msgHint.textContent = len >= 15 ? `${len}/3000 chars · Ready` : `${len}/15 min · Max 3000`;
          msgHint.classList.toggle('is-ready', len >= 15);
        }
      });
    });

    const websiteEl = document.getElementById('website');
    if (websiteEl) {
      websiteEl.addEventListener('blur', () => {
        if (websiteEl.value.trim()) {
          websiteEl.value = normalizeUrl(websiteEl.value);
        }
      });
    }

    const buildMailtoLink = (name, email, website, service, budget, timeline, message) => {
      const subject = encodeURIComponent(`Quote Request (${service}) — ${name}`);
      const body = encodeURIComponent(
        `Name: ${name}\nEmail: ${email}\nWebsite: ${website || 'Not provided'}\nService: ${service}\nBudget: ${budget || 'Not specified'}\nTimeline: ${timeline || 'Not specified'}\n\nDetails:\n${message}`
      );
      return `mailto:${businessEmail}?subject=${subject}&body=${body}`;
    };

    const resetPills = () => {
      document.querySelectorAll('.choice-pill.is-selected').forEach((p) => {
        p.classList.remove('is-selected');
        p.setAttribute('aria-pressed', 'false');
      });
      const bIn = document.getElementById('budgetInput');
      const tIn = document.getElementById('timelineInput');
      if (bIn) bIn.value = '';
      if (tIn) tIn.value = '';
    };

    let isSubmitting = false;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isSubmitting) return;

      formStatus.className = 'form-status';
      formStatus.textContent = '';
      fieldIds.forEach((id) => setFieldError(id, ''));
      if (errTurnstile) errTurnstile.textContent = '';

      // Single off-screen honeypot + minimum human timing check
      const hpRef = document.getElementById('projectRefCode')?.value.trim() || '';
      const elapsedMs = Date.now() - loadedAt;
      if (hpRef || elapsedMs < 1200) {
        formStatus.className = 'form-status is-success';
        formStatus.textContent = 'Thank you. Your enquiry has been received.';
        form.reset();
        resetPills();
        return;
      }

      const name = form.name.value.trim();
      const email = form.email.value.trim();
      const websiteNormalized = normalizeUrl(form.website.value);
      if (websiteEl) websiteEl.value = websiteNormalized;
      const service = form.service.value.trim();
      const budget = document.getElementById('budgetInput')?.value.trim() || '';
      const timeline = document.getElementById('timelineInput')?.value.trim() || '';
      const message = form.message.value.trim();

      let firstInvalid = null;
      const fail = (id, msg) => {
        setFieldError(id, msg);
        if (!firstInvalid) firstInvalid = document.getElementById(id);
      };

      if (name.length < 2 || name.length > 100 || !/[a-zA-Z\u00C0-\u024F]{2,}/.test(name) || /https?:\/\//i.test(name)) {
        fail('name', 'Please enter your full name (2–100 characters, letters only).');
      }
      if (!email || email.length > 150 || !emailRegex.test(email)) {
        fail('email', 'Please enter a valid email address.');
      }
      if (websiteNormalized.length > 200 || !isValidUrl(websiteNormalized)) {
        fail('website', 'Please enter a valid domain (e.g. yourwebsite.com) or leave blank.');
      }
      if (!service) {
        fail('service', 'Please select a WordPress solution.');
      }
      if (message.length < 15 || message.length > 3000) {
        fail('message', 'Please describe your project (15–3000 characters).');
      }

      if (firstInvalid) {
        firstInvalid.focus({ preventScroll: false });
        return;
      }

      if (TURNSTILE_SITE_KEY && !turnstileToken) {
        if (errTurnstile) errTurnstile.textContent = 'Please complete the security check above.';
        return;
      }

      const mailtoFallback = buildMailtoLink(name, email, websiteNormalized, service, budget, timeline, message);

      if (window.location.protocol === 'file:') {
        showStatusError('Local file preview cannot reach /api/quote.', mailtoFallback);
        return;
      }

      isSubmitting = true;
      setLoadingState(true);
      formStatus.className = 'form-status is-loading';
      formStatus.textContent = 'Sending your quote request, please wait...';

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);

      try {
        const res = await fetch('/api/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            email,
            website: websiteNormalized,
            service,
            budget,
            timeline,
            message,
            project_ref_code: hpRef,
            elapsedMs,
            turnstileToken,
          }),
          signal: controller.signal,
        });

        const data = await res.json().catch(() => null);

        if (!res.ok || !data?.ok) {
          if (data?.fieldErrors && typeof data.fieldErrors === 'object') {
            let serverFirstInvalid = null;
            Object.entries(data.fieldErrors).forEach(([id, msg]) => {
              if (fieldIds.includes(id) && typeof msg === 'string') {
                setFieldError(id, msg);
                if (!serverFirstInvalid) serverFirstInvalid = document.getElementById(id);
              }
            });
            serverFirstInvalid?.focus({ preventScroll: false });
          }
          showStatusError(
            data?.error || 'Unable to submit your quote request right now.',
            res.status === 400 ? '' : mailtoFallback
          );
          return;
        }

        formStatus.className = 'form-status is-success';
        formStatus.textContent =
          data.message ||
          `Thanks, ${name}! Your quote request has been sent to ${businessEmail}, and a confirmation email is on its way.`;
        form.reset();
        resetPills();
        if (msgHint) {
          msgHint.textContent = '0/15 min · Max 3000';
          msgHint.classList.remove('is-ready');
        }
        if (window.turnstile && turnstileWidgetId !== null) {
          window.turnstile.reset(turnstileWidgetId);
          turnstileToken = '';
        }
      } catch (err) {
        const msg =
          err?.name === 'AbortError'
            ? 'The request timed out.'
            : 'Submission failed due to a network error.';
        showStatusError(msg, mailtoFallback);
      } finally {
        clearTimeout(timeoutId);
        isSubmitting = false;
        setLoadingState(false);
      }
    });
  }
});
