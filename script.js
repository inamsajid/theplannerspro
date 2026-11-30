'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const header = document.getElementById('siteHeader');
  const progressBar = document.getElementById('scrollProgress');
  const menuToggle = document.getElementById('menuToggle');
  const mobileDrawer = document.getElementById('mobileDrawer');
  const parallaxBand = document.getElementById('parallaxStatBand');
  const parallaxBg = document.getElementById('statParallaxBg');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 1. Scroll progress bar, header state & smooth parallax for green stat band
  let ticking = false;
  const updateParallax = () => {
    if (!parallaxBand || !parallaxBg || reduceMotion) return;
    const rect = parallaxBand.getBoundingClientRect();
    const viewH = window.innerHeight;
    if (rect.bottom >= 0 && rect.top <= viewH) {
      const progress = (viewH / 2 - (rect.top + rect.height / 2)) / viewH;
      const shift = Math.max(-56, Math.min(56, progress * 110));
      parallaxBg.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0)`;
    }
  };

  const onScroll = () => {
    const scrollY = window.scrollY;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    if (progressBar && maxScroll > 0) {
      progressBar.style.width = `${Math.min(100, (scrollY / maxScroll) * 100)}%`;
    }
    if (header) {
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

  // 2. Hero 3-slide rotatable carousel (auto-rotate, controls, swipe & keyboard)
  const heroSlider = document.getElementById('heroSlider');
  if (heroSlider) {
    const slides = Array.from(heroSlider.querySelectorAll('.hero-slide'));
    const dots = Array.from(heroSlider.querySelectorAll('.hero-dot'));
    const prevBtn = document.getElementById('heroPrev');
    const nextBtn = document.getElementById('heroNext');
    let currentIndex = 0;
    let timerId = null;

    const showSlide = (idx) => {
      currentIndex = (idx + slides.length) % slides.length;
      const activeSlide = slides[currentIndex];
      const isDark = activeSlide?.dataset.theme === 'dark';

      slides.forEach((slide, i) => {
        const active = i === currentIndex;
        slide.classList.toggle('is-active', active);
        slide.setAttribute('aria-hidden', String(!active));
      });

      dots.forEach((dot, i) => {
        const active = i === currentIndex;
        dot.classList.toggle('is-active', active);
        dot.setAttribute('aria-selected', String(active));
        // Restart CSS progress bar animation cleanly
        const bar = dot.querySelector('.dot-bar i');
        if (bar && active) {
          bar.style.animation = 'none';
          void bar.offsetWidth;
          bar.style.animation = '';
        }
      });

      heroSlider.classList.toggle('is-dark-slide', isDark);
      if (header) header.classList.toggle('is-hero-dark', isDark);
    };

    const stopRotation = () => {
      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
      heroSlider.classList.add('is-paused');
    };

    const startRotation = () => {
      if (reduceMotion || slides.length < 2) return;
      stopRotation();
      heroSlider.classList.remove('is-paused');
      timerId = setInterval(() => {
        showSlide(currentIndex + 1);
      }, 6000);
    };

    prevBtn?.addEventListener('click', () => {
      showSlide(currentIndex - 1);
      startRotation();
    });

    nextBtn?.addEventListener('click', () => {
      showSlide(currentIndex + 1);
      startRotation();
    });

    dots.forEach((dot) => {
      dot.addEventListener('click', () => {
        showSlide(Number(dot.dataset.goto));
        startRotation();
      });
    });

    heroSlider.addEventListener('mouseenter', stopRotation);
    heroSlider.addEventListener('mouseleave', startRotation);
    heroSlider.addEventListener('focusin', stopRotation);
    heroSlider.addEventListener('focusout', (e) => {
      if (!heroSlider.contains(e.relatedTarget)) startRotation();
    });

    heroSlider.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') {
        showSlide(currentIndex + 1);
        startRotation();
      } else if (e.key === 'ArrowLeft') {
        showSlide(currentIndex - 1);
        startRotation();
      }
    });

    let touchStartX = 0;
    heroSlider.addEventListener('touchstart', (e) => {
      touchStartX = e.changedTouches[0].clientX;
    }, { passive: true });
    heroSlider.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].clientX - touchStartX;
      if (Math.abs(dx) > 48) {
        showSlide(dx < 0 ? currentIndex + 1 : currentIndex - 1);
        startRotation();
      }
    }, { passive: true });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopRotation();
      else startRotation();
    });

    showSlide(0);
    startRotation();
  }

  // 3. Mobile navigation drawer
  if (menuToggle && mobileDrawer) {
    const toggleDrawer = (forceClose = false) => {
      const isOpen = forceClose ? false : menuToggle.getAttribute('aria-expanded') !== 'true';
      menuToggle.setAttribute('aria-expanded', String(isOpen));
      mobileDrawer.setAttribute('aria-hidden', String(!isOpen));
      mobileDrawer.classList.toggle('is-open', isOpen);
    };
    menuToggle.addEventListener('click', () => toggleDrawer(false));
    mobileDrawer.querySelectorAll('a').forEach((a) => {
      a.addEventListener('click', () => toggleDrawer(true));
    });
  }

  // 3. IntersectionObserver staggered reveals & SVG ring animations
  const revealNodes = document.querySelectorAll('[data-reveal]');
  revealNodes.forEach((node) => {
    if (node.dataset.delay) {
      node.style.setProperty('--delay', node.dataset.delay);
    }
  });

  const ringsGrid = document.getElementById('processRings');
  const targets = [...revealNodes, ringsGrid].filter(Boolean);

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
    targets.forEach((el) => io.observe(el));
  } else {
    targets.forEach((el) => el.classList.add('is-visible', 'is-animated'));
  }

  // 4. Smooth counter animation on the emerald stat band
  const counters = document.querySelectorAll('.counter-num[data-count]');
  if ('IntersectionObserver' in window && counters.length) {
    const cio = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const el = entry.target;
          const target = Number(el.dataset.count);
          const prefix = el.dataset.prefix || '';
          const suffix = el.dataset.suffix || '';
          const duration = 900;
          const start = performance.now();

          const step = (now) => {
            const p = Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(1 - p, 3);
            el.textContent = `${prefix}${Math.round(target * eased)}${suffix}`;
            if (p < 1) requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
          cio.unobserve(el);
        });
      },
      { threshold: 0.4 }
    );
    counters.forEach((c) => cio.observe(c));
  }

  // 5. Active nav highlight on scroll
  const navLinks = Array.from(document.querySelectorAll('.desktop-nav .nav-link'));
  const sectionPairs = navLinks
    .map((l) => ({ link: l, sec: document.querySelector(l.getAttribute('href')) }))
    .filter((p) => p.sec);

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

  // 7. FAQ Accordion
  const faqItems = document.querySelectorAll('.faq-item');
  faqItems.forEach((item) => {
    const btn = item.querySelector('.faq-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const open = item.classList.contains('is-open');
      faqItems.forEach((other) => {
        other.classList.remove('is-open');
        other.querySelector('.faq-btn')?.setAttribute('aria-expanded', 'false');
      });
      if (!open) {
        item.classList.add('is-open');
        btn.setAttribute('aria-expanded', 'true');
      }
    });
  });

  // 8. Pricing button -> Contact form pre-selection
  const serviceSelect = document.getElementById('service');
  const contactSection = document.getElementById('contact');
  const pickService = (value) => {
    if (serviceSelect && value) serviceSelect.value = value;
    if (contactSection) {
      contactSection.scrollIntoView({ behavior: 'smooth' });
      setTimeout(() => document.getElementById('name')?.focus({ preventScroll: true }), 550);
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

  // 9. Copy email button
  const copyBtn = document.getElementById('copyEmailBtn');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const email = copyBtn.dataset.email;
      try {
        await navigator.clipboard.writeText(email);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => { copyBtn.textContent = 'Copy email'; }, 1800);
      } catch {
        window.location.href = `mailto:${email}`;
      }
    });
  }

  // 10. Foolproof Enquiry / Get Quote Form (Dual Honeypot, Timing Gate, Normalization & Netlify POST)
  const form = document.getElementById('enquiryForm');
  const formStatus = document.getElementById('formStatus');
  if (form && formStatus) {
    const businessEmail = 'info@theplannerspro.com';
    const loadedAt = Date.now();
    const submitBtn = document.getElementById('submitBtn');
    const msgHint = document.getElementById('msgCharHint');
    const replytoField = document.getElementById('replytoField');
    const fieldIds = ['name', 'email', 'website', 'service', 'message'];

    const setFieldError = (id, msg) => {
      const input = document.getElementById(id);
      const err = document.getElementById(`err-${id}`);
      if (err) err.textContent = msg;
      if (input) {
        input.classList.toggle('is-invalid', Boolean(msg));
        input.setAttribute('aria-invalid', msg ? 'true' : 'false');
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

    // Live error clearing & character count helper
    fieldIds.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const evt = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        setFieldError(id, '');
        if (id === 'message' && msgHint) {
          const len = el.value.trim().length;
          msgHint.textContent = len >= 15 ? `${len} chars · Ready` : `${len}/15 min characters`;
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

    const buildMailtoLink = (name, email, website, service, message) => {
      const subject = encodeURIComponent(`Quote Request (${service}) — ${name}`);
      const body = encodeURIComponent(
        `Name: ${name}\nEmail: ${email}\nWebsite: ${website || 'Not provided'}\nService: ${service}\n\nDetails:\n${message}`
      );
      return `mailto:${businessEmail}?subject=${subject}&body=${body}`;
    };

    let isSubmitting = false;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isSubmitting) return;

      formStatus.className = 'form-status';
      formStatus.innerHTML = '';
      fieldIds.forEach((id) => setFieldError(id, ''));

      // Honeypot & human-timing bot checks
      const hp1 = document.getElementById('botField')?.value.trim() || '';
      const hp2 = document.getElementById('hpCompanyFax')?.value.trim() || '';
      if (hp1 || hp2 || Date.now() - loadedAt < 1200) {
        formStatus.classList.add('is-success');
        formStatus.textContent = 'Thank you. Your enquiry has been received.';
        form.reset();
        return;
      }

      const name = form.name.value.trim();
      const email = form.email.value.trim();
      const websiteNormalized = normalizeUrl(form.website.value);
      if (websiteEl) websiteEl.value = websiteNormalized;
      const service = form.service.value.trim();
      const message = form.message.value.trim();

      let firstInvalid = null;
      const fail = (id, msg) => {
        setFieldError(id, msg);
        if (!firstInvalid) firstInvalid = document.getElementById(id);
      };

      if (name.length < 2 || !/[a-zA-Z\u00C0-\u024F]{2,}/.test(name) || /https?:\/\//i.test(name)) {
        fail('name', 'Please enter your full name (letters only).');
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        fail('email', 'Please enter a valid email address.');
      }
      if (!isValidUrl(websiteNormalized)) {
        fail('website', 'Please enter a valid domain (e.g. yourwebsite.com) or leave blank.');
      }
      if (!service) {
        fail('service', 'Please select a WordPress solution.');
      }
      if (message.length < 15) {
        fail('message', 'Please describe your project (at least 15 characters).');
      }

      if (firstInvalid) {
        firstInvalid.focus({ preventScroll: false });
        return;
      }

      if (replytoField) replytoField.value = email;
      const mailtoFallback = buildMailtoLink(name, email, websiteNormalized, service, message);

      if (['localhost', '127.0.0.1', ''].includes(window.location.hostname)) {
        formStatus.classList.add('is-success');
        formStatus.innerHTML = `Enquiry validated for <strong>${businessEmail}</strong>! Ready to submit on Netlify, or <a href="${mailtoFallback}">open directly in your email app</a>.`;
        form.reset();
        if (msgHint) { msgHint.textContent = 'Min 15 characters'; msgHint.classList.remove('is-ready'); }
        return;
      }

      isSubmitting = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending Enquiry...';
      }

      try {
        const res = await fetch('/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(new FormData(form)).toString(),
        });
        if (!res.ok) throw new Error('Submit error');
        formStatus.classList.add('is-success');
        formStatus.innerHTML = `Thanks, ${name.replace(/[<>&"]/g, '')}! Your enquiry has been submitted to <strong>${businessEmail}</strong>. Expect a reply within 1–2 business days.`;
        form.reset();
        if (msgHint) { msgHint.textContent = 'Min 15 characters'; msgHint.classList.remove('is-ready'); }
      } catch {
        formStatus.classList.add('is-error');
        formStatus.innerHTML = `Automatic submission failed. Please <a href="${mailtoFallback}">email ${businessEmail} directly</a> with your pre-filled details.`;
      } finally {
        isSubmitting = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Send Project Enquiry';
        }
      }
    });
  }
});
