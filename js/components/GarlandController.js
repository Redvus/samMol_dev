// ============================================
// components/GarlandController.js
// Гирлянда + фон из веток + мелодия
// ============================================

export default class GarlandController {
    constructor(options = {}) {
        this.options = {
            containerSelector: '#garlandContainer',
            minBulbs: 7,
            maxBulbs: 21,
            bulbWidth: 64,
            minGap: 20,
            soundEnabled: true,
            topRandom: false,

            // 🌿 Фон из веток
            branchImage: '/assets/images/newYear/spruceBranch_1.png', // Путь к вашей ветке
            branchHeight: 120,                                // Высота зоны с ветками (px)
            branchOpacity: 1,                                 // Прозрачность веток

            // 🎵 Мелодия
            melodyEnabled: true,
            melodyBeatDuration: 0.5,
            melodyButtonSelector: null,
            melodyButtonText: '🎵 Ёлочка',
            melodyButtonPosition: 'right',

            debug: false,
            ...options,
        };

        this.container = null;
        this.bulbs = [];
        this.audioCtx = null;
        this.resizeTimer = null;

        this.melodyPlaying = false;
        this.melodyTimers = [];
        this.melodyBtn = null;

        this.freq = {
            C4: 261.63, D4: 293.66, E4: 329.63,
            F4: 349.23, G4: 392.00, A4: 440.00, B4: 493.88,
        };
        this.notesOrder = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4'];
        this.noteNames = { C4: 'До', D4: 'Ре', E4: 'Ми', F4: 'Фа', G4: 'Соль', A4: 'Ля', B4: 'Си' };
        this.colors = {
            C4: '#ff4d4d', D4: '#ff9f1c', E4: '#ffd60a',
            F4: '#2ec4b6', G4: '#3a86ff', A4: '#8e44ad', B4: '#ff6b9d',
        };

        this.MELODY = [
            { note: 'C4', beats: 1 }, { note: 'C4', beats: 1 }, { note: 'C4', beats: 1 }, { note: 'E4', beats: 2 },
            { note: 'D4', beats: 1 }, { note: 'D4', beats: 1 }, { note: 'D4', beats: 1 }, { note: 'G4', beats: 2 },
            { note: 'E4', beats: 1 }, { note: 'E4', beats: 1 }, { note: 'E4', beats: 1 }, { note: 'A4', beats: 2 },
            { note: 'G4', beats: 1 }, { note: 'G4', beats: 1 }, { note: 'E4', beats: 2 }, { note: 'C4', beats: 2 },
            { note: 'D4', beats: 1 }, { note: 'D4', beats: 1 }, { note: 'D4', beats: 1 }, { note: 'G4', beats: 2 },
            { note: 'F4', beats: 1 }, { note: 'F4', beats: 1 }, { note: 'E4', beats: 2 }, { note: 'D4', beats: 2 },
            { note: 'C4', beats: 1 }, { note: 'C4', beats: 1 }, { note: 'C4', beats: 1 }, { note: 'E4', beats: 2 },
            { note: 'D4', beats: 1 }, { note: 'D4', beats: 1 }, { note: 'D4', beats: 1 }, { note: 'C4', beats: 3 },
        ];

        this._onResize = this._debouncedResize.bind(this);
    }

    // ---------- Lifecycle ----------
    init() {
        this.container = document.querySelector(this.options.containerSelector);
        if (!this.container) {
            this._log('контейнер не найден, гирлянда пропущена');
            return;
        }

        this._buildBackground();
        this._build();
        this._buildMelodyButton();
        window.addEventListener('resize', this._onResize);

        this._log('инициализирована');
    }

    destroy() {
        this._stopMelody();
        window.removeEventListener('resize', this._onResize);
        if (this.container) this.container.innerHTML = '';
        if (this.melodyBtn && this.melodyBtn.parentNode) {
            this.melodyBtn.parentNode.removeChild(this.melodyBtn);
        }
        this.melodyBtn = null;
        this.bulbs = [];
        if (this.audioCtx) {
            this.audioCtx.close().catch(() => {});
            this.audioCtx = null;
        }
    }

    // ---------- 🌿 Фон из веток ----------
    _buildBackground() {
        if (!this.options.branchImage) return;

        // Убедимся, что контейнер позиционирован
        if (getComputedStyle(this.container).position === 'static') {
            this.container.style.position = 'relative';
        }

        // Создаём слой с ветками
        const branchLayer = document.createElement('div');
        branchLayer.className = 'garland__branches';

        // Инлайн-стили, чтобы компонент работал без правок CSS
        Object.assign(branchLayer.style, {
            position: 'absolute',
            top: '-3rem',
            left: '0',
            width: '100%',
            height: `${this.options.branchHeight}px`,
            backgroundImage: `url('${this.options.branchImage}')`,
            backgroundRepeat: 'repeat-x',
            backgroundPosition: 'top center',
            backgroundSize: `auto ${this.options.branchHeight}px`, // Высота ветки = branchHeight
            pointerEvents: 'none', // Чтобы ветка не перекрывала клики
            opacity: this.options.branchOpacity,
            zIndex: '0',
        });

        this.container.appendChild(branchLayer);
    }

    // ---------- Построение ламп ----------
    _build() {
        const width = this.container.clientWidth || window.innerWidth;
        this._renderBulbs(this._calcBulbCount(width));
    }

    _calcBulbCount(width) {
        const { bulbWidth, minGap, minBulbs, maxBulbs } = this.options;
        const raw = Math.floor(width / (bulbWidth + minGap));
        return Math.max(minBulbs, Math.min(maxBulbs, raw));
    }

    _renderBulbs(count) {
        // Очищаем только лампы, фон не трогаем
        const oldRow = this.container.querySelector('.garland__bulbs');
        if (oldRow) oldRow.remove();

        this.bulbs = [];

        const row = document.createElement('div');
        row.className = 'garland__bulbs';

        // Слой с лампами должен быть выше веток
        Object.assign(row.style, {
            position: 'relative',
            zIndex: '2',
            display: 'flex',
            justifyContent: 'space-around',
            alignItems: 'flex-start',
            width: '100%',
            paddingTop: '20px', // Отступ сверху, чтобы лампы висели на ветке
        });

        for (let i = 0; i < count; i++) {
            const note = this.notesOrder[i % this.notesOrder.length];
            const bulb = this._createBulb(note, i);
            row.appendChild(bulb);
            this.bulbs.push(bulb);
        }

        this.container.appendChild(row);
    }

    _createBulb(note, index) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'garland__bulb';
        el.dataset.note = note;
        el.style.setProperty('--color', this.colors[note]);

        if (this.options.topRandom) {
            el.style.setProperty('--offset', (index % 3) * 4 + 'px');
        }

        el.setAttribute('aria-label', `Нота ${this.noteNames[note]}`);

        el.innerHTML = `
            <span class="garland__socket"></span>
            <span class="garland__glass"></span>
        `;

        el.addEventListener('mouseenter', () => this._trigger(note, el));
        el.addEventListener('touchstart', (e) => {
            e.preventDefault();
            this._trigger(note, el);
        }, { passive: false });
        el.addEventListener('click', () => this._trigger(note, el));

        return el;
    }

    _trigger(note, el) {
        this._playNote(note);
        el.classList.add('is-active');
        setTimeout(() => el.classList.remove('is-active'), 400);
    }

    // ---------- 🎵 Мелодия ----------
    _buildMelodyButton() {
        if (!this.options.melodyEnabled) return;

        if (this.options.melodyButtonSelector) {
            this.melodyBtn = document.querySelector(this.options.melodyButtonSelector);
            if (this.melodyBtn) {
                this.melodyBtn.addEventListener('click', () => this._toggleMelody());
                this._syncMelodyButton();
            }
            return;
        }

        if (this.options.melodyButtonPosition === 'none') return;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'garland__melody-btn';
        btn.textContent = this.options.melodyButtonText;
        btn.setAttribute('aria-label', 'Сыграть мелодию «В лесу родилась ёлочка»');

        // Кнопка должна быть выше веток и ламп
        Object.assign(btn.style, {
            position: 'absolute',
            top: '50%',
            transform: 'translateY(-50%)',
            zIndex: '10',
        });

        btn.addEventListener('click', () => this._toggleMelody());
        this.melodyBtn = btn;

        if (this.options.melodyButtonPosition === 'right') {
            btn.style.right = '16px';
            this.container.appendChild(btn);
        } else if (this.options.melodyButtonPosition === 'left') {
            btn.style.left = '16px';
            this.container.appendChild(btn);
        }

        this._syncMelodyButton();
    }

    _syncMelodyButton() {
        if (!this.melodyBtn) return;
        const playing = this.melodyPlaying;

        this.melodyBtn.classList.toggle('is-playing', playing);
        this.melodyBtn.disabled = playing;
        this.melodyBtn.textContent = playing ? '🎶 Играет…' : this.options.melodyButtonText;
        this.melodyBtn.setAttribute('aria-pressed', String(playing));
    }

    _toggleMelody() {
        if (this.melodyPlaying) this._stopMelody();
        else this._playMelody();
    }

    _playMelody() {
        const ctx = this._getAudioCtx();
        if (ctx.state === 'suspended') ctx.resume();

        this.melodyPlaying = true;
        this._syncMelodyButton();

        let time = 0;
        const beat = this.options.melodyBeatDuration;

        this.MELODY.forEach((step) => {
            const note = step.note;
            const duration = step.beats * beat;
            const startTime = time;

            const timer = setTimeout(() => {
                if (!this.melodyPlaying) return;
                this._playNote(note, duration);
                this._flashBulbs(note, duration * 1000);
            }, startTime * 1000);
            this.melodyTimers.push(timer);

            time += duration;
        });

        const endTimer = setTimeout(() => this._stopMelody(), time * 1000 + 200);
        this.melodyTimers.push(endTimer);
    }

    _stopMelody() {
        this.melodyPlaying = false;
        this.melodyTimers.forEach(t => clearTimeout(t));
        this.melodyTimers = [];
        this._syncMelodyButton();
        this.bulbs.forEach(b => b.classList.remove('is-active'));
    }

    _flashBulbs(note, durationMs = 400) {
        const matching = this.bulbs.filter(b => b.dataset.note === note);
        if (!matching.length) return;
        matching.forEach(b => {
            b.classList.add('is-active');
            setTimeout(() => b.classList.remove('is-active'), Math.max(250, durationMs - 50));
        });
    }

    // ---------- Звук ----------
    _getAudioCtx() {
        if (!this.audioCtx) {
            this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }
        if (this.audioCtx.state === 'suspended') this.audioCtx.resume();
        return this.audioCtx;
    }

    _playNote(note, durationSec = 0.9) {
        if (!this.options.soundEnabled) return;

        const ctx = this._getAudioCtx();
        const freq = this.freq[note];
        const now = ctx.currentTime;
        const duration = Math.max(0.1, durationSec);

        const master = ctx.createGain();
        master.gain.setValueAtTime(0, now);
        master.gain.linearRampToValueAtTime(0.3, now + 0.01);
        master.gain.exponentialRampToValueAtTime(0.001, now + duration);
        master.connect(ctx.destination);

        [{ r: 1, g: 1.0 }, { r: 2, g: 0.5 }, { r: 3, g: 0.25 }, { r: 4, g: 0.12 }].forEach(({ r, g }) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = freq * r;
            gain.gain.value = g;
            osc.connect(gain).connect(master);
            osc.start(now);
            osc.stop(now + duration);
        });
    }

    // ---------- Ресайз ----------
    _debouncedResize() {
        clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => {
            if (!this.container) return;
            const count = this._calcBulbCount(this.container.clientWidth || window.innerWidth);
            if (count !== this.bulbs.length) {
                this._renderBulbs(count);
            }
        }, 150);
    }

    _log(msg) {
        if (this.options.debug) console.log(`🎄 Garland: ${msg}`);
    }
}