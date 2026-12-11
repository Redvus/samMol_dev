// ============================================
// components/SnowfallController.js
// Падающий снег: ветер + подсветка + сугроб + курсор
// ============================================

export default class SnowfallController {
    constructor(options = {}) {
        this.options = {
            containerSelector: null,
            count: 60,
            minSize: 2,
            maxSize: 6,
            minSpeed: 1.5,
            maxSpeed: 4,
            drift: 0.6,
            driftChange: 0.02,
            opacity: 0.85,
            fadeTop: 0,
            fadeBottom: 0,
            color: '#ffffff',
            zIndex: 9990,
            respectReducedMotion: true,

            // 🌬️ Ветер
            windEnabled: true,
            windMin: 0.2,
            windMax: 1.8,
            windChangeInterval: 4000,
            windSmoothness: 0.015,

            // 🎄 Подсветка от гирлянды
            garlandEnabled: true,
            garlandSelector: '.garland__bulb',
            garlandRadius: 120,
            garlandIntensity: 0.8,

            // 📱 Адаптив
            mobileBreakpoint: 768,
            mobileCountFactor: 0.5,

            // 🏔️ Сугроб
            driftEnabled: true,
            driftMaxHeight: 60,          // максимальная высота сугроба (px)
            driftGrowSpeed: 0.04,        // насколько прибавляется за «пойманную» снежинку
            driftMelting: 0.005,         // таяние за кадр (0 = не тает)
            driftColor: 'rgba(255,255,255,0.9)',
            driftWaves: 24,              // количество «волн» на сугробе

            // 🖱️ Реакция на курсор
            cursorEnabled: true,
            cursorRadius: 100,           // радиус влияния (px)
            cursorForce: 6,              // сила отталкивания

            debug: false,
            ...options,
        };

        this.container = null;
        this.canvas = null;
        this.ctx = null;
        this.flakes = [];
        this.rafId = null;
        this.resizeTimer = null;
        this.windTimer = null;
        this.running = false;
        this.dpr = 1;
        this.width = 0;
        this.height = 0;

        // Ветер
        this.wind = 0;
        this.windTarget = 0;

        // Гирлянда
        this.garlandBulbs = [];
        this.garlandColors = [];

        // Сугроб: массив высот по X
        this.driftHeights = [];       // текущая высота в каждой точке
        this.driftTargets = [];       // целевая высота (куда растём)
        this.driftTotal = 0;          // общая масса (для сброса при ресайзе)

        // Курсор
        this.mouse = { x: -9999, y: -9999, active: false };
        this._onMouseMove = this._handleMouseMove.bind(this);
        this._onMouseLeave = this._handleMouseLeave.bind(this);

        this._onResize = this._debouncedResize.bind(this);
        this._onVisibility = this._handleVisibility.bind(this);
    }

    // ---------- Lifecycle ----------
    init() {
        if (this.options.respectReducedMotion &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            this._log('prefers-reduced-motion — снег отключён');
            return;
        }

        this._createCanvas();
        this._resize();
        this._cacheGarland();
        this._initWind();

        window.addEventListener('resize', this._onResize);
        document.addEventListener('visibilitychange', this._onVisibility);

        if (this.options.cursorEnabled) {
            this.canvas.parentElement.addEventListener('mousemove', this._onMouseMove);
            this.canvas.parentElement.addEventListener('mouseleave', this._onMouseLeave);
        }

        this.running = true;
        this._loop();

        this._log(`инициализирован, снежинок: ${this.flakes.length}`);
    }

    destroy() {
        this.running = false;
        cancelAnimationFrame(this.rafId);
        clearInterval(this.windTimer);
        window.removeEventListener('resize', this._onResize);
        document.removeEventListener('visibilitychange', this._onVisibility);

        if (this.canvas && this.canvas.parentElement) {
            this.canvas.parentElement.removeEventListener('mousemove', this._onMouseMove);
            this.canvas.parentElement.removeEventListener('mouseleave', this._onMouseLeave);
        }
        if (this.canvas && this.canvas.parentNode) {
            this.canvas.parentNode.removeChild(this.canvas);
        }
        this.flakes = [];
        this.canvas = null;
        this.ctx = null;
    }

    // ---------- Canvas ----------
    _createCanvas() {
        this.canvas = document.createElement('canvas');
        this.canvas.className = 'snowfall';
        this.canvas.style.position = 'fixed';
        this.canvas.style.top = '0';
        this.canvas.style.left = '0';
        this.canvas.style.width = '100%';
        this.canvas.style.height = '100%';
        this.canvas.style.pointerEvents = 'none';
        this.canvas.style.zIndex = String(this.options.zIndex);

        const parent = this.options.containerSelector
            ? document.querySelector(this.options.containerSelector)
            : document.body;

        if (!parent) { this._log('контейнер не найден'); return; }
        if (parent !== document.body) this.canvas.style.position = 'absolute';

        parent.appendChild(this.canvas);
        this.ctx = this.canvas.getContext('2d');
    }

    _resize() {
        if (!this.canvas) return;
        this.dpr = window.devicePixelRatio || 1;

        const parent = this.canvas.parentElement;
        const w = (parent === document.body) ? window.innerWidth : parent.clientWidth;
        const h = (parent === document.body) ? window.innerHeight : parent.clientHeight;

        this.canvas.width = w * this.dpr;
        this.canvas.height = h * this.dpr;
        this.canvas.style.width = w + 'px';
        this.canvas.style.height = h + 'px';

        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.width = w;
        this.height = h;

        this._initDrift();
        this._spawnFlakes();
    }

    // ---------- Адаптив ----------
    _getEffectiveCount() {
        const { count, mobileBreakpoint, mobileCountFactor } = this.options;
        if (window.innerWidth <= mobileBreakpoint) {
            return Math.max(10, Math.round(count * mobileCountFactor));
        }
        return count;
    }

    // ---------- Снежинки ----------
    _spawnFlakes() {
        const effectiveCount = this._getEffectiveCount();
        const { minSize, maxSize, minSpeed, maxSpeed, opacity } = this.options;

        this.flakes = [];
        for (let i = 0; i < effectiveCount; i++) {
            this.flakes.push(this._createFlake(minSize, maxSize, minSpeed, maxSpeed, opacity, true));
        }
    }

    _createFlake(minSize, maxSize, minSpeed, maxSpeed, opacity, initial = false) {
        const size = minSize + Math.random() * (maxSize - minSize);
        return {
            x: Math.random() * this.width,
            y: initial ? Math.random() * this.height : -size - Math.random() * this.height * 0.3,
            r: size / 2,
            speed: minSpeed + Math.random() * (maxSpeed - minSpeed),
            drift: (Math.random() - 0.5) * 2 * this.options.drift,
            driftTarget: (Math.random() - 0.5) * 2 * this.options.drift,
            opacity: opacity * (0.5 + Math.random() * 0.5),
            wobble: Math.random() * Math.PI * 2,
            wobbleSpeed: 0.005 + Math.random() * 0.01,
            // Для отталкивания от курсора
            vx: 0,
            vy: 0,
        };
    }

    _resetFlake(f) {
        const { minSize, maxSize, minSpeed, maxSpeed, opacity } = this.options;
        Object.assign(f, this._createFlake(minSize, maxSize, minSpeed, maxSpeed, opacity, false));
    }

    // ---------- Ветер ----------
    _initWind() {
        if (!this.options.windEnabled) return;
        this._pickNewWind();
        this.windTimer = setInterval(() => this._pickNewWind(), this.options.windChangeInterval);
    }

    _pickNewWind() {
        const { windMin, windMax } = this.options;
        const magnitude = windMin + Math.random() * (windMax - windMin);
        const direction = Math.random() < 0.5 ? -1 : 1;
        this.windTarget = magnitude * direction;
    }

    // ---------- Гирлянда ----------
    _cacheGarland() {
        if (!this.options.garlandEnabled) return;
        this._refreshGarlandCache();
        setTimeout(() => this._refreshGarlandCache(), 1000);
    }

    _refreshGarlandCache() {
        if (!this.options.garlandEnabled) return;
        const nodes = document.querySelectorAll(this.options.garlandSelector);
        if (!nodes.length) { this._log('гирлянда не найдена'); return; }

        this.garlandBulbs = Array.from(nodes);
        this.garlandColors = this.garlandBulbs.map(bulb => {
            const color = getComputedStyle(bulb).getPropertyValue('--color').trim();
            return color || null;
        });
        this._log(`подсветка: ${this.garlandBulbs.length} лампочек`);
    }

    _getGarlandTint(x, y) {
        if (!this.options.garlandEnabled || !this.garlandBulbs.length) return null;

        const radius = this.options.garlandRadius;
        const radiusSq = radius * radius;
        let bestDistSq = radiusSq;
        let bestColor = null;

        for (let i = 0; i < this.garlandBulbs.length; i++) {
            const bulb = this.garlandBulbs[i];
            const rect = bulb.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;

            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const dx = x - cx;
            const dy = y - cy;
            const distSq = dx * dx + dy * dy;

            if (distSq < bestDistSq) {
                bestDistSq = distSq;
                bestColor = this.garlandColors[i];
            }
        }

        if (!bestColor) return null;
        const dist = Math.sqrt(bestDistSq);
        const intensity = 1 - dist / radius;
        return { color: bestColor, intensity: Math.max(0, intensity) };
    }

    // ---------- Сугроб ----------
    _initDrift() {
        if (!this.options.driftEnabled) return;
        // Создаём массив «точек» по X — столько, сколько волн
        const waves = this.options.driftWaves;
        this.driftHeights = new Array(waves).fill(0);
        this.driftTargets = new Array(waves).fill(0);
        this.driftTotal = 0;
        this._log(`сугроб: ${waves} точек`);
    }

    /**
     * Добавить снег в точку x (снежинка упала на сугроб)
     */
    _addToDrift(x) {
        if (!this.options.driftEnabled || !this.driftHeights.length) return;

        const waves = this.driftHeights.length;
        // Определяем индекс точки по x
        const idx = Math.max(0, Math.min(waves - 1, Math.floor((x / this.width) * waves)));

        // Добавляем основную массу + немного соседям (чтобы сугроб был «пухлым»)
        const addAmount = this.options.driftGrowSpeed;
        this.driftTargets[idx] += addAmount;
        if (idx > 0) this.driftTargets[idx - 1] += addAmount * 0.4;
        if (idx < waves - 1) this.driftTargets[idx + 1] += addAmount * 0.4;

        // Ограничиваем максимальную высоту
        const maxH = this.options.driftMaxHeight;
        for (let i = 0; i < waves; i++) {
            if (this.driftTargets[i] > maxH) this.driftTargets[i] = maxH;
        }
    }

    _updateDrift() {
        if (!this.options.driftEnabled || !this.driftHeights.length) return;
        const waves = this.driftHeights.length;
        const melting = this.options.driftMelting;

        for (let i = 0; i < waves; i++) {
            // Плавно подтягиваем высоту к цели (снег «оседает»)
            this.driftHeights[i] += (this.driftTargets[i] - this.driftHeights[i]) * 0.03;

            // Медленное таяние
            if (melting > 0) {
                this.driftTargets[i] = Math.max(0, this.driftTargets[i] - melting);
            }

            // Плавное растекание в стороны (снег «сползает»)
            if (i > 0 && this.driftHeights[i] > this.driftHeights[i - 1] + 3) {
                const diff = (this.driftHeights[i] - this.driftHeights[i - 1]) * 0.02;
                this.driftHeights[i] -= diff;
                this.driftHeights[i - 1] += diff;
            }
            if (i < waves - 1 && this.driftHeights[i] > this.driftHeights[i + 1] + 3) {
                const diff = (this.driftHeights[i] - this.driftHeights[i + 1]) * 0.02;
                this.driftHeights[i] -= diff;
                this.driftHeights[i + 1] += diff;
            }
        }
    }

    _drawDrift() {
        if (!this.options.driftEnabled || !this.driftHeights.length) return;

        const waves = this.driftHeights.length;
        const step = this.width / (waves - 1);
        const baseY = this.height;
        const color = this.options.driftColor;

        this.ctx.beginPath();
        this.ctx.moveTo(0, baseY);

        // Верхняя граница сугроба — плавная кривая через квадратичные Безье
        for (let i = 0; i < waves; i++) {
            const x = i * step;
            const y = baseY - this.driftHeights[i];

            if (i === 0) {
                this.ctx.lineTo(x, y);
            } else {
                const prevX = (i - 1) * step;
                const prevY = baseY - this.driftHeights[i - 1];
                const cpX = (prevX + x) / 2;
                // Контрольная точка посередине, чтобы сгладить
                this.ctx.quadraticCurveTo(cpX, prevY, x, y);
            }
        }

        this.ctx.lineTo(this.width, baseY);
        this.ctx.closePath();

        // Нежный градиент для «пухлости»
        const grad = this.ctx.createLinearGradient(0, baseY - this.options.driftMaxHeight, 0, baseY);
        grad.addColorStop(0, 'rgba(255,255,255,0.95)');
        grad.addColorStop(1, 'rgba(220,230,255,0.85)');
        this.ctx.fillStyle = color === 'rgba(255,255,255,0.9)' ? grad : color;
        this.ctx.fill();
    }

    // ---------- Курсор ----------
    _handleMouseMove(e) {
        const rect = this.canvas.getBoundingClientRect();
        // Координаты мыши в системе canvas (CSS-px)
        this.mouse.x = e.clientX - rect.left;
        this.mouse.y = e.clientY - rect.top;
        this.mouse.active = true;
    }

    _handleMouseLeave() {
        this.mouse.active = false;
        this.mouse.x = -9999;
        this.mouse.y = -9999;
    }

    // ---------- Анимация ----------
    _loop() {
        if (!this.running) return;
        this._update();
        this._draw();
        this.rafId = requestAnimationFrame(() => this._loop());
    }

    _update() {
        this.wind += (this.windTarget - this.wind) * this.options.windSmoothness;

        const { driftChange } = this.options;
        const h = this.height;

        // Курсор
        const cursorActive = this.options.cursorEnabled && this.mouse.active;
        const cursorR = this.options.cursorRadius;
        const cursorRSq = cursorR * cursorR;
        const cursorForce = this.options.cursorForce;

        for (const f of this.flakes) {
            // --- Падение ---
            f.y += f.speed;

            // --- Дрейф ---
            if (Math.random() < driftChange) {
                f.driftTarget = (Math.random() - 0.5) * 2 * this.options.drift;
            }
            f.drift += (f.driftTarget - f.drift) * 0.02;

            // --- Ветер + дрейф + покачивание ---
            f.wobble += f.wobbleSpeed;
            f.x += f.drift + this.wind + Math.sin(f.wobble) * 0.4;

            // --- Отталкивание от курсора ---
            if (cursorActive) {
                const dx = f.x - this.mouse.x;
                const dy = f.y - this.mouse.y;
                const distSq = dx * dx + dy * dy;

                if (distSq < cursorRSq && distSq > 0.01) {
                    const dist = Math.sqrt(distSq);
                    const force = (1 - dist / cursorR) * cursorForce;

                    // Направление от курсора
                    const nx = dx / dist;
                    const ny = dy / dist;

                    // Применяем импульс к смещению
                    f.x += nx * force;
                    f.y += ny * force;

                    // Небольшой «взброс» вверх для эффекта
                    f.y -= force * 0.15;
                }
            }

            // --- Заворачивание по X ---
            if (f.x < -10) f.x = this.width + 10;
            if (f.x > this.width + 10) f.x = -10;

            // --- Достиг низа / сугроба ---
            const driftHeight = this._getDriftHeightAt(f.x);
            const floorY = h - driftHeight;

            if (f.y - f.r > h + this.options.fadeBottom) {
                // Улетел ниже экрана — не попал на сугроб
                this._resetFlake(f);
            } else if (this.options.driftEnabled && f.y - f.r > floorY - 2) {
                // Попал на сугроб → добавляем снег
                this._addToDrift(f.x);
                this._resetFlake(f);
            }
        }

        this._updateDrift();
    }

    /**
     * Высота сугроба в точке x (с линейной интерполяцией между точками)
     */
    _getDriftHeightAt(x) {
        if (!this.options.driftEnabled || !this.driftHeights.length) return 0;

        const waves = this.driftHeights.length;
        const step = this.width / (waves - 1);
        const pos = x / step;
        const idx = Math.floor(pos);
        const frac = pos - idx;

        if (idx < 0) return this.driftHeights[0];
        if (idx >= waves - 1) return this.driftHeights[waves - 1];

        return this.driftHeights[idx] * (1 - frac) + this.driftHeights[idx + 1] * frac;
    }

    _draw() {
        const { fadeTop, fadeBottom, color, garlandIntensity } = this.options;
        this.ctx.clearRect(0, 0, this.width, this.height);

        // Сугроб — под снежинками
        this._drawDrift();

        // Снежинки
        for (const f of this.flakes) {
            let alpha = f.opacity;
            if (fadeTop > 0 && f.y < fadeTop) alpha *= f.y / fadeTop;
            if (fadeBottom > 0 && f.y > this.height - fadeBottom) {
                alpha *= (this.height - f.y) / fadeBottom;
            }
            alpha = Math.max(0, Math.min(1, alpha));
            if (alpha <= 0.01) continue;

            let fill = color;
            const tint = this._getGarlandTint(f.x, f.y);
            if (tint) {
                fill = this._blendColors(color, tint.color, tint.intensity * garlandIntensity);
            }

            this.ctx.globalAlpha = alpha;
            this.ctx.fillStyle = fill;
            this.ctx.beginPath();
            this.ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            this.ctx.fill();
        }

        this.ctx.globalAlpha = 1;
    }

    _blendColors(a, b, t) {
        const pa = this._parseHex(a);
        const pb = this._parseHex(b);
        if (!pa || !pb) return a;
        const r = Math.round(pa.r + (pb.r - pa.r) * t);
        const g = Math.round(pa.g + (pb.g - pa.g) * t);
        const bch = Math.round(pa.b + (pb.b - pa.b) * t);
        return `rgb(${r},${g},${bch})`;
    }

    _parseHex(hex) {
        if (!hex) return null;
        hex = hex.trim();
        if (hex[0] === '#') hex = hex.slice(1);
        if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
        if (hex.length !== 6) return null;
        return {
            r: parseInt(hex.slice(0, 2), 16),
            g: parseInt(hex.slice(2, 4), 16),
            b: parseInt(hex.slice(4, 6), 16),
        };
    }

    // ---------- Ресайз / видимость ----------
    _debouncedResize() {
        clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => {
            this._resize();
            this._refreshGarlandCache();
            this._log('resize');
        }, 150);
    }

    _handleVisibility() {
        if (document.hidden) {
            this.running = false;
            cancelAnimationFrame(this.rafId);
        } else if (!this.running && this.canvas) {
            this.running = true;
            this.flakes.forEach(f => { if (f.y > this.height) this._resetFlake(f); });
            this._loop();
        }
    }

    _log(msg) {
        if (this.options.debug) console.log(`❄️ Snowfall: ${msg}`);
    }
}