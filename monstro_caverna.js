/**
 * monstro_caverna.js — Chefe "Rei Demônio" do Reino Demoníaco (modelo de criatura das cavernas).
 *
 * Modelo procedural: criatura humanoide com chifres, garras, presas e armadura dourada.
 * Golpes: Garra, Esmagar, Mordida, Rugido e Combo de garras. O dano só sai quando a
 * garra, o pé, a cabeça ou a onda de choque chega perto do jogador.
 * Fase 2 libera o Rugido; fase 3 deixa os golpes mais rápidos.
 *
 * Depende de: THREE (global). Usa Game.renderer, se existir, para os reflexos do metal.
 * API (igual à do antigo gerenciador do Rei Demônio):
 *   const m = new MonstroCavernaManager(scene, world, player, { onPlayerHit, onDeath });
 *   await m.spawn(x, z);
 *   m.update(dt);
 *   m.checkPlayerAttack(playerPos, playerRot, range) → { hit, kills }
 *   m.dispose();
 */
(function (global) {
    'use strict';

    const DEF = {
        label: 'Rei Demônio',
        hp: 900,
        aggroRange: 22,        // distância para acordar
        leash: 14,             // não sai muito da sala
        attackRange: 5.2,      // alcance para iniciar um golpe
        bodyRadius: 1.9,
        clawDamage: 40,        // garra
        slamDamage: 46,        // pisada (Esmagar)
        biteDamage: 44,        // mordida
        roarDamage: 26,        // rugido (onda de choque)
        comboDamage: 30,       // cada garrada do combo
        clawReach: 2.3,        // alcance da mão (plano horizontal)
        slamReach: 3.0,        // alcance do pé
        biteReach: 2.6,        // alcance da cabeça
        roarRadius: 6.5,
        speedFactor: 0.8,      // deixa os golpes mais rápidos (menos pausa)
        wakeRange: 12,         // distância em que o rei levanta do trono
        quakeTime: 2.4,        // duração do tremor ao rugir
        xp: 600,
        goldMin: 300,
        goldMax: 450
    };

    // Velocidade e cadência por fase (índice = fase - 1)
    const PHASES = [
        { speed: 2.3, atkCd: 1.6 },
        { speed: 2.9, atkCd: 1.2 },
        { speed: 3.5, atkCd: 0.95 }
    ];

    // Pose de repouso: junta → [rx, ry, rz]; y e z movem o corpo
    const BASE = {
        col: [0.18, 0, 0], peito: [0.14, 0, 0], pesc: [0.05, 0, 0], cab: [-0.25, 0, 0], mand: [0.12, 0, 0], quadril: [0, 0, 0],
        omE: [0.05, 0, -0.38], omD: [0.05, 0, 0.38], coE: [-0.55, 0, 0], coD: [-0.55, 0, 0], maoE: [-0.1, 0, 0], maoD: [-0.1, 0, 0],
        cxE: [-0.35, 0, -0.12], cxD: [-0.35, 0, 0.12], joE: [0.65, 0, 0], joD: [0.65, 0, 0], peE: [-0.3, 0, 0], peD: [-0.3, 0, 0],
        y: [2.22], z: [0]
    };
    const POSE_KEYS = Object.keys(BASE);
    const P = (o) => Object.assign({}, BASE, o);

    // Sentado no trono: quadril no assento, coxas para frente e canelas para baixo
    const SIT = P({
        col: [-0.05, 0, 0], peito: [0, 0, 0], pesc: [-0.05, 0, 0], cab: [-0.1, 0, 0], mand: [0.05, 0, 0],
        omE: [-0.9, 0, -0.25], omD: [-0.9, 0, 0.25], coE: [-0.67, 0, 0], coD: [-0.67, 0, 0], maoE: [0, 0, 0], maoD: [0, 0, 0],
        cxE: [-1.57, 0, -0.12], cxD: [-1.57, 0, 0.12], joE: [1.57, 0, 0], joD: [1.57, 0, 0], peE: [0, 0, 0], peD: [0, 0, 0],
        y: [1.28], z: [0]
    });

    // Golpes: [duração, pose alvo (null = segura a anterior), evento no fim do trecho]
    const GOLPES = {
        'Garra': [
            [0.35, P({ col: [0, -0.6, 0], peito: [0, -0.4, 0], omD: [-1, -0.5, 1.5], coD: [-1, 0, 0], mand: [0.35, 0, 0] })],
            [0.16, P({ col: [0.45, 0.6, 0], peito: [0.25, 0.45, 0], omD: [-1.4, 0, -0.5], coD: [-0.25, 0, 0], mand: [0.6, 0, 0], z: [0.7] }), 'garra'],
            [0.25, P({ col: [0.4, 0.5, 0], omD: [-0.8, 0, -0.5], z: [0.6] })],
            [0.4, BASE]
        ],
        'Esmagar': [
            [0.55, P({ col: [-0.3, 0, 0], peito: [-0.25, 0, 0], omE: [-2.9, 0, -0.4], omD: [-2.9, 0, 0.4], coE: [-0.5, 0, 0], coD: [-0.5, 0, 0], mand: [0.6, 0, 0], y: [2.4] })],
            [0.16, P({ col: [0.8, 0, 0], peito: [0.35, 0, 0], cab: [-0.8, 0, 0], omE: [-1.4, 0, -0.2], omD: [-1.4, 0, 0.2], coE: [-0.15, 0, 0], coD: [-0.15, 0, 0], cxE: [-1, 0, -0.2], cxD: [-1, 0, 0.2], joE: [1.5, 0, 0], joD: [1.5, 0, 0], peE: [-0.5, 0, 0], peD: [-0.5, 0, 0], y: [1.75], z: [0.4] }), 'esmagar'],
            [0.4, null],
            [0.5, BASE]
        ],
        'Mordida': [
            [0.35, P({ col: [-0.15, 0, 0], pesc: [-0.3, 0, 0], mand: [0.9, 0, 0], omE: [0.5, 0, -0.8], omD: [0.5, 0, 0.8], z: [-0.4] })],
            [0.15, P({ col: [0.65, 0, 0], pesc: [0.5, 0, 0], cab: [-0.6, 0, 0], mand: [1, 0, 0], omE: [-1, 0, -0.6], omD: [-1, 0, 0.6], cxE: [-0.9, 0, -0.12], joE: [1, 0, 0], y: [2.05], z: [1.3] })],
            [0.09, P({ col: [0.65, 0, 0], pesc: [0.5, 0, 0], cab: [-0.5, 0, 0], mand: [0, 0, 0], z: [1.3] }), 'mordida'],
            [0.5, BASE]
        ],
        'Rugido': [
            [0.4, P({ col: [0.5, 0, 0], cab: [0.2, 0, 0], omE: [-0.4, 0, -0.2], omD: [-0.4, 0, 0.2], y: [2] })],
            [0.25, P({ col: [-0.25, 0, 0], peito: [-0.3, 0, 0], cab: [-0.55, 0, 0], mand: [1.05, 0, 0], omE: [0.2, 0, -1.3], omD: [0.2, 0, 1.3], coE: [-1.1, 0, 0], coD: [-1.1, 0, 0] }), 'rugido'],
            [1, null],
            [0.6, BASE]
        ],
        'Combo de garras': [
            [0.3, P({ col: [0.1, -0.7, 0], peito: [0.05, -0.45, 0], omD: [-1.2, -0.4, 1.5], coD: [-0.9, 0, 0], omE: [-0.6, 0, -0.5], coE: [-1.2, 0, 0], mand: [0.4, 0, 0], z: [0.1] })],
            [0.13, P({ col: [0.4, 0.65, 0], peito: [0.2, 0.45, 0], omD: [-1.4, 0, -0.6], coD: [-0.2, 0, 0], omE: [-0.9, 0.4, -1.5], coE: [-0.9, 0, 0], mand: [0.7, 0, 0], z: [0.6] }), 'corte'],
            [0.22, P({ col: [0.25, 0.75, 0], peito: [0.1, 0.5, 0], omD: [-0.8, 0, -0.6], coD: [-0.9, 0, 0], omE: [-1.2, 0.4, -1.6], coE: [-0.9, 0, 0], mand: [0.5, 0, 0], z: [0.7] })],
            [0.13, P({ col: [0.45, -0.65, 0], peito: [0.2, -0.45, 0], omE: [-1.4, 0, 0.6], coE: [-0.2, 0, 0], omD: [-0.6, 0, 0.7], coD: [-1.2, 0, 0], mand: [0.9, 0, 0], z: [1.1] }), 'corte'],
            [0.25, null],
            [0.45, BASE]
        ],
        // Levantar do trono: inclina, estende as pernas e rugindo ao ficar de pé
        Levantar: [
            [0.8, P({ col: [0.45, 0, 0], peito: [0.3, 0, 0], cab: [-0.2, 0, 0], omE: [-1.2, 0, -0.3], omD: [-1.2, 0, 0.3], coE: [-1.4, 0, 0], coD: [-1.4, 0, 0], cxE: [-1.1, 0, -0.12], cxD: [-1.1, 0, 0.12], joE: [1.2, 0, 0], joD: [1.2, 0, 0], y: [1.8], z: [0.2] })],
            [0.9, P({ col: [0.18, 0, 0], peito: [0.05, 0, 0], omE: [0.05, 0, -0.38], omD: [0.05, 0, 0.38], coE: [-0.55, 0, 0], coD: [-0.55, 0, 0], cxE: [-0.35, 0, -0.12], cxD: [-0.35, 0, 0.12], joE: [0.65, 0, 0], joD: [0.65, 0, 0], y: [2.22], z: [0.3] }), 'levantar'],
            [0.6, BASE]
        ]
    };

    // Sequência pronta para cada golpe: pose de cada trecho já resolvida e com a duração reduzida
    const SEQ = {};
    for (const name of Object.keys(GOLPES)) {
        let last = BASE;
        SEQ[name] = GOLPES[name].map(([d, p, e]) => {
            last = p || last;
            return [d * DEF.speedFactor, last, e || null];
        });
    }

    // ---------------------------------------------------------------------
    // Texturas e reflexos
    // ---------------------------------------------------------------------
    let _tex = null;
    let _env = null;

    function noiseTex() {
        if (_tex) return _tex;
        const cv = document.createElement('canvas');
        cv.width = cv.height = 512;
        const g = cv.getContext('2d');
        g.fillStyle = '#bbb';
        g.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 9000; i++) {
            const v = Math.random() * 255 | 0;
            g.fillStyle = `rgba(${v},${v},${v},.35)`;
            g.beginPath();
            g.arc(Math.random() * 512, Math.random() * 512, 1 + Math.random() ** 3 * 7, 0, 7);
            g.fill();
        }
        _tex = new THREE.CanvasTexture(cv);
        _tex.wrapS = _tex.wrapT = THREE.RepeatWrapping;
        _tex.repeat.set(2, 2);
        return _tex;
    }

    function envFrom(renderer) {
        if (_env || !renderer) return _env;
        const ec = document.createElement('canvas');
        ec.width = 256; ec.height = 128;
        const eg = ec.getContext('2d');
        const gr = eg.createLinearGradient(0, 0, 0, 128);
        [[0, '#8fa6c0'], [0.42, '#fff1d0'], [0.55, '#6b4a2a'], [1, '#17100a']].forEach((a) => gr.addColorStop(a[0], a[1]));
        eg.fillStyle = gr;
        eg.fillRect(0, 0, 256, 128);
        eg.fillStyle = '#fff';
        for (const x of [30, 120, 200]) eg.fillRect(x, 18, 14, 34);
        const et = new THREE.CanvasTexture(ec);
        et.mapping = THREE.EquirectangularReflectionMapping;
        _env = new THREE.PMREMGenerator(renderer).fromEquirectangular(et).texture;
        return _env;
    }

    // ---------------------------------------------------------------------
    // Modelo
    // ---------------------------------------------------------------------
    function buildMonster(renderer) {
        const T = THREE;
        const tex = noiseTex();
        const env = envFrom(renderer);
        const mat = (c, o) => new T.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.6 }, o));

        const pele = mat(0xffffff, { vertexColors: true, bumpMap: tex, bumpScale: 0.035, roughnessMap: tex, roughness: 0.85 });
        const osso = mat(0xcbb993, { bumpMap: tex, bumpScale: 0.02, roughness: 0.45 });
        const garra = mat(0x1d1713, { roughness: 0.25 });
        const boca = mat(0x4a0d10, { roughness: 0.3 });
        const olho = new T.MeshBasicMaterial({ color: 0xffb020 });
        const ferro = mat(0xe8ac2e, { metalness: 1, roughness: 0.28, envMap: env, envMapIntensity: 1.2, bumpMap: tex, bumpScale: 0.006, side: T.DoubleSide });
        const bronze = mat(0xffe08a, { metalness: 1, roughness: 0.18, envMap: env, envMapIntensity: 1.3 });
        const couro = mat(0x2b1a10, { roughness: 0.9 });
        const rubi = mat(0xb0101c, { metalness: 0.4, roughness: 0.08, envMap: env, emissive: 0x400006 });

        const ruido = (x, y, z) => Math.sin(x * 9 + Math.sin(z * 7)) * Math.sin(y * 11 + Math.sin(x * 5)) * Math.sin(z * 8 + y * 3);
        const c1 = new T.Color(0x66705a), c2 = new T.Color(0x33271f);
        // Deforma a carne com ruído e pinta por altura/profundidade
        function carne(geo, a = 0.025) {
            const p = geo.attributes.position, cor = [], v = new T.Vector3(), c = new T.Color();
            for (let i = 0; i < p.count; i++) {
                v.fromBufferAttribute(p, i);
                const n = ruido(v.x, v.y, v.z) + 0.5 * ruido(v.z * 2.7, v.x * 2.7, v.y * 2.7);
                v.multiplyScalar(1 + n * a);
                p.setXYZ(i, v.x, v.y, v.z);
                c.copy(c1).lerp(c2, T.MathUtils.clamp(0.4 + n * 0.8 - v.z * 0.5, 0, 1));
                cor.push(c.r, c.g, c.b);
            }
            geo.setAttribute('color', new T.Float32BufferAttribute(cor, 3));
            geo.computeVertexNormals();
            return geo;
        }

        const root = new T.Group();
        const J = {};
        const add = (geo, m, x = 0, y = 0, z = 0, parent) => {
            const o = new T.Mesh(geo, m);
            o.position.set(x, y, z);
            o.castShadow = o.receiveShadow = true;
            (parent || root).add(o);
            return o;
        };
        const massa = (p, x, y, z, sx, sy, sz) => add(carne(new T.SphereGeometry(1, 48, 36).scale(sx, sy, sz)), pele, x, y, z, p);
        const membro = (p, len, r1, r2, b) => {
            const pts = [];
            for (let i = 0; i <= 24; i++) {
                const t = i / 24;
                pts.push(new T.Vector2(T.MathUtils.lerp(r2, r1, t) + Math.sin(Math.PI * t) ** 2 * b * (0.6 + t * 0.6), -len + len * t));
            }
            add(carne(new T.LatheGeometry(pts, 32, Math.PI)), pele, 0, 0, 0, p);
            massa(p, 0, 0, 0, r1 * 1.08, r1 * 1.08, r1 * 1.08);
        };
        const chifre = (p, m, r, len, curva, x, y, z, rx, rz) => {
            const q = new T.ConeGeometry(r, len, 12, 16);
            q.translate(0, len / 2, 0);
            const a = q.attributes.position;
            for (let i = 0; i < a.count; i++) {
                const t = a.getY(i) / len;
                a.setZ(i, a.getZ(i) + curva * t * t);
                const s = 1 + 0.08 * Math.sin(t * 45);
                a.setX(i, a.getX(i) * s);
            }
            q.computeVertexNormals();
            const o = add(q, m, x, y, z, p);
            o.rotation.set(rx, 0, rz);
            return o;
        };
        const junta = (n, p, x, y, z) => {
            const o = new T.Group();
            o.position.set(x, y, z);
            p.add(o);
            return (J[n] = o);
        };

        // Esqueleto: quadril → tronco → cabeça, braços e pernas articulados
        const quadril = junta('quadril', root, 0, 2.35, 0);
        massa(quadril, 0, 0, 0, 0.5, 0.38, 0.36);
        const col = junta('col', quadril, 0, 0.2, 0);
        massa(col, 0, 0.35, 0, 0.48, 0.55, 0.36);
        for (let i = 0; i < 3; i++) for (const s of [-1, 1]) massa(col, s * 0.14, 0.1 + i * 0.24, 0.28, 0.15, 0.12, 0.1);
        const peito = junta('peito', col, 0, 0.75, 0);
        massa(peito, 0, 0.3, -0.05, 0.82, 0.62, 0.52);
        for (const s of [-1, 1]) {
            massa(peito, s * 0.34, 0.36, 0.28, 0.43, 0.31, 0.24);
            massa(peito, s * 0.34, 0.72, -0.12, 0.45, 0.3, 0.34);
        }
        for (let i = 0; i < 7; i++) chifre(i < 4 ? peito : col, osso, 0.08, 0.5 - Math.abs(i - 2) * 0.05, -0.15, 0, i < 4 ? 0.8 - i * 0.25 : 0.8 - (i - 3) * 0.22, i < 4 ? -0.5 : -0.34, -1.25, 0);
        const pesc = junta('pesc', peito, 0, 0.8, 0.1);
        massa(pesc, 0, 0.05, 0.04, 0.3, 0.34, 0.3);
        const cab = junta('cab', pesc, 0, 0.35, 0.15);
        massa(cab, 0, 0.16, 0, 0.38, 0.34, 0.4);
        massa(cab, 0, 0.27, 0.27, 0.36, 0.11, 0.18);
        massa(cab, 0, 0.06, 0.36, 0.22, 0.15, 0.22);
        add(new T.SphereGeometry(0.2, 24, 16).scale(1, 0.4, 1), boca, 0, -0.06, 0.26, cab);
        for (const s of [-1, 1]) {
            add(new T.SphereGeometry(0.055, 16, 12), olho, s * 0.15, 0.17, 0.38, cab);
            add(new T.SphereGeometry(0.018, 8, 8), garra, s * 0.15, 0.17, 0.432, cab).scale.y = 2.4;
            chifre(cab, osso, 0.12, 0.85, -0.5, s * 0.25, 0.35, 0, -0.35, -s * 0.8);
            chifre(cab, pele.clone(), 0.1, 0.38, -0.1, s * 0.34, 0.12, -0.05, -0.4, -s * 1.5).material.setValues({ vertexColors: false, color: 0x4b4a38 });
        }
        const mand = junta('mand', cab, 0, -0.05, 0.02);
        massa(mand, 0, -0.12, 0.22, 0.29, 0.11, 0.3);
        for (let i = -3; i <= 3; i++) {
            const x = i * 0.065, z = 0.5 - i * i * 0.012, k = Math.abs(i) === 2 ? 2 : 1;
            chifre(cab, osso, 0.025, 0.08 * k, 0, x, 0, z, Math.PI, 0);
            chifre(mand, osso, 0.025, 0.09 * k, 0, x, -0.07, z - 0.04, 0, 0);
        }
        // Braços (ombro → cotovelo → punho → garras) e pernas (quadril → joelho → pé)
        for (const s of [-1, 1]) {
            const L = s < 0 ? 'E' : 'D';
            const om = junta('om' + L, peito, s * 0.9, 0.55, 0);
            massa(om, s * 0.04, 0, 0, 0.36, 0.34, 0.34);
            membro(om, 1.05, 0.25, 0.17, 0.11);
            chifre(om, osso, 0.09, 0.4, -0.1, s * 0.2, 0.22, 0, 0, -s * 0.7);
            const co = junta('co' + L, om, 0, -1.05, 0);
            membro(co, 1, 0.19, 0.13, 0.12);
            const mao = junta('mao' + L, co, 0, -1, 0);
            massa(mao, 0, -0.15, 0, 0.2, 0.22, 0.13);
            for (let i = 0; i < 4; i++) {
                const d = new T.Group();
                d.position.set((i - 1.5) * 0.1, -0.3, 0);
                d.rotation.set(0.3, 0, (i - 1.5) * 0.12);
                mao.add(d);
                membro(d, 0.28, 0.055, 0.045, 0.01);
                chifre(d, garra, 0.045, 0.32, 0.16, 0, -0.26, 0, Math.PI, 0);
            }
            const cx = junta('cx' + L, quadril, s * 0.3, -0.1, 0);
            membro(cx, 1.1, 0.3, 0.17, 0.11);
            const jo = junta('jo' + L, cx, 0, -1.1, 0);
            membro(jo, 1, 0.2, 0.11, 0.1);
            const pe = junta('pe' + L, jo, 0, -1, 0);
            massa(pe, 0, -0.04, 0.18, 0.22, 0.13, 0.37);
            for (let i = -1; i <= 1; i++) chifre(pe, garra, 0.05, 0.25, -0.08, i * 0.12, -0.08, 0.46, 1.75, 0);
        }

        // Armadura dourada: peitoral, gola, cinto, ombreiras e braçadeiras
        const casco = (p, a, b, c, d, sx, sy, sz, x, y, z) => add(new T.SphereGeometry(1, 40, 24, a, b, c, d).scale(sx, sy, sz), ferro, x, y, z, p);
        const aro = (p, r, x, y, z, sz = 1, m = bronze) => add(new T.TorusGeometry(r, 0.035, 10, 48).rotateX(Math.PI / 2).scale(1, 1, sz), m, x, y, z, p);
        const rebite = (p, x, y, z) => add(new T.SphereGeometry(0.035, 10, 8), bronze, x, y, z, p);
        const tubo = (p, r1, r2, h, y) => {
            add(new T.CylinderGeometry(r1, r2, h, 32, 1, true), ferro, 0, y, 0, p);
            aro(p, r1, 0, y + h / 2, 0);
            aro(p, r2, 0, y - h / 2, 0);
        };
        casco(peito, 0.1, Math.PI - 0.2, 0.65, 1.65, 0.9, 0.68, 0.67, 0, 0.32, 0);
        casco(peito, Math.PI + 0.1, Math.PI - 0.2, 0.65, 1.65, 0.9, 0.68, 0.62, 0, 0.32, -0.04);
        add(new T.BoxGeometry(0.07, 0.7, 0.06), bronze, 0, 0.28, 0.66, peito);
        for (const s of [-1, 1]) for (let i = 0; i < 3; i++) rebite(peito, s * (0.2 + i * 0.18), 0.62, 0.6 - i * 0.07);
        aro(quadril, 0.53, 0, 0.16, 0, 0.78, couro);
        add(new T.OctahedronGeometry(0.15), bronze, 0, 0.16, 0.45, quadril);
        for (let i = 0; i < 8; i++) {
            const a = i * Math.PI / 4;
            const o = add(new T.BoxGeometry(0.3, 0.52, 0.05), i % 2 ? couro : ferro, Math.sin(a) * 0.57, -0.14, Math.cos(a) * 0.47, quadril);
            o.rotation.order = 'YXZ';
            o.rotation.set(-0.2, a, 0);
        }
        casco(cab, 0, Math.PI * 2, 0, 1.15, 0.43, 0.4, 0.49, 0, 0.17, 0.02);
        add(new T.BoxGeometry(0.06, 0.22, 0.05), bronze, 0, 0.25, 0.5, cab);
        aro(cab, 0.397, 0, 0.333, 0.02, 1.14);
        for (let i = 0; i < 14; i++) {
            const a = i * Math.PI / 7;
            rebite(cab, Math.sin(a) * 0.42, 0.365, 0.02 + Math.cos(a) * 0.47).scale.setScalar(0.65);
        }
        add(new T.TubeGeometry(new T.CatmullRomCurve3([-1.3, -0.65, 0, 0.65, 1.15].map((a) => new T.Vector3(0, 0.17 + 0.41 * Math.cos(a), 0.02 + 0.5 * Math.sin(a)))), 32, 0.035, 10), bronze, 0, 0, 0, cab);
        for (let i = 0; i < 9; i++) {
            const a = -1.35 + i * 0.27;
            chifre(cab, bronze, 0.045, 0.16 + 0.18 * Math.sin(Math.PI * (i + 1) / 10), -0.12, 0, 0.17 + 0.4 * Math.cos(a), 0.02 + 0.49 * Math.sin(a), a, 0);
        }
        add(new T.OctahedronGeometry(0.075).scale(0.8, 1.25, 0.6), rubi, 0, 0.43, 0.47, cab);
        add(new T.TorusGeometry(0.085, 0.016, 8, 24).scale(0.8, 1.25, 1), bronze, 0, 0.43, 0.46, cab);
        for (const s of [-1, 1]) {
            casco(cab, (s > 0 ? Math.PI : 0) - 0.5, 1, 1.15, 0.95, 0.44, 0.4, 0.48, 0, 0.17, 0.02);
            rebite(cab, s * 0.44, 0.17, 0.04);
            for (let i = 0; i < 3; i++) chifre(cab, i % 2 ? ferro : bronze, 0.055, 0.52 - i * 0.1, -0.16, s * 0.41, 0.32 - i * 0.09, -0.04 - i * 0.03, -1 - i * 0.22, -s * 0.45);
        }
        for (const s of [-1, 1]) {
            const L = s < 0 ? 'E' : 'D';
            const om = J['om' + L];
            for (let i = 0; i < 2; i++) {
                const o = casco(om, 0, Math.PI * 2, 0, 1.45, 0.48 - i * 0.05, 0.4, 0.46 - i * 0.05, s * (0.08 + i * 0.08), 0.08 - i * 0.22, 0);
                o.rotation.z = -s * (0.4 + i * 0.3);
            }
            chifre(om, ferro, 0.08, 0.4, 0, s * 0.16, 0.44, 0, 0, -s * 0.4);
            tubo(J['co' + L], 0.3, 0.18, 0.5, -0.72);
            tubo(J['jo' + L], 0.27, 0.16, 0.68, -0.56);
            casco(J['jo' + L], 0, Math.PI * 2, 0, 1.7, 0.24, 0.2, 0.24, 0, 0, 0.08).rotation.x = Math.PI / 2;
        }

        // Anel vermelho no chão (marca o território)
        const ring = new T.Mesh(new T.RingGeometry(2.6, 3.0, 48), new T.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff5500, emissiveIntensity: 1.1, transparent: true, opacity: 0.7 }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.05;
        root.add(ring);

        // Barra de vida e nome (olham para a câmera)
        const hud = new T.Group();
        hud.position.set(0, 6.4, 0);
        root.add(hud);
        const barBg = new T.Mesh(new T.PlaneGeometry(2.6, 0.24), new T.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.8, depthWrite: false }));
        const barFg = new T.Mesh(new T.PlaneGeometry(2.5, 0.16), new T.MeshBasicMaterial({ color: 0xdc2626, depthWrite: false }));
        barFg.position.z = 0.01;
        hud.add(barBg, barFg);
        const nameSprite = makeNameSprite(DEF.label);
        nameSprite.position.set(0, 0.5, 0);
        nameSprite.material.depthTest = false;
        nameSprite.renderOrder = 10;
        hud.add(nameSprite);

        return { root, J, ring, hud, barBg, barFg, eyeMat: olho, trimMat: rubi, mats: { ferro, bronze } };
    }

    function makeNameSprite(text) {
        const c = document.createElement('canvas');
        c.width = 512; c.height = 96;
        const g = c.getContext('2d');
        g.font = 'bold 48px serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillRect(0, 0, 512, 96);
        g.fillStyle = '#ffd2a0';
        g.fillText(text, 256, 50);
        const tex = new THREE.CanvasTexture(c);
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
        sprite.scale.set(3.2, 0.6, 1);
        return sprite;
    }

    // ---------------------------------------------------------------------
    // GERENCIADOR
    // ---------------------------------------------------------------------
    class MonstroCavernaManager {
        constructor(scene, world, player, options = {}) {
            this.scene = scene;
            this.world = world;
            this.player = player;
            this.onPlayerHit = options.onPlayerHit || null;
            this.onDeath = options.onDeath || null;
            this.seatHeight = options.seatHeight || 0;   // altura do assento (ex.: base do trono)
            this.boss = null;
            this._fx = [];
            this._quake = 0;
        }

        async spawn(x, z) {
            const renderer = (typeof Game !== 'undefined' && Game.renderer) ? Game.renderer : null;
            const parts = buildMonster(renderer);
            const y = this.world.getTerrainHeight(x, z) + this.seatHeight;
            const pos = new THREE.Vector3(x, y, z);
            const home = pos.clone();
            parts.root.position.copy(pos);
            parts.root.rotation.y = 0; // sentado de frente para o jogador, que chega pela entrada
            this.scene.add(parts.root);

            this.boss = {
                parts,
                pos,
                home,
                hp: DEF.hp,
                maxHp: DEF.hp,
                phase: 1,
                state: 'SEATED',   // SEATED | RISING | CHASE | DORMANT | DEAD
                atkCd: 0,
                act: null,          // golpe em andamento
                pose: Object.assign({}, SIT),
                animTime: 0,
                roarT: 0,
                moving: false,
                hitFlash: 0,
                alive: true,
                deathT: 0,
                rotY: 0
            };
            this._updateHud();
            return this.boss;
        }

        get alive() {
            return !!(this.boss && this.boss.alive);
        }

        update(dt) {
            const b = this.boss;
            if (!b) return;
            this._updateFx(dt);
            if (!b.alive) {
                this._animateDeath(dt);
                return;
            }

            b.animTime += dt;
            if (b.hitFlash > 0) b.hitFlash -= dt;
            if (b.roarT > 0) b.roarT -= dt;
            if (b.atkCd > 0) b.atkCd -= dt;

            const pp = this.player.position;
            const dx = pp.x - b.pos.x, dz = pp.z - b.pos.z;
            const dist = Math.hypot(dx, dz);

            // Fase conforme a vida restante
            const r = b.hp / b.maxHp;
            const ph = r <= 0.33 ? 3 : (r <= 0.66 ? 2 : 1);
            if (ph !== b.phase) this._setPhase(ph);

            if (b.state === 'SEATED') {
                b.moving = false;
                if (dist < DEF.wakeRange) this._wake();
            } else if (b.state === 'DORMANT') {
                b.moving = false;
                if (dist < DEF.aggroRange) {
                    b.state = 'CHASE';
                    this._toast('O Rei Demônio acordou!', 'amber');
                }
            } else if (b.act) {
                this._runAct(dt);
            } else {
                if (b.state === 'RISING') b.state = 'CHASE';
                // Jogador fugiu da sala: o monstro volta a dormir
                if (dist > 30) {
                    b.state = 'DORMANT';
                    b.moving = false;
                    this._moveToward(b.home.x, b.home.z, 3, dt);
                } else {
                    this._chooseAction(dt, dist);
                }
            }

            // Só gira para o jogador depois de ficar de pé (CHASE); sentado ou levantando, mantém a frente do trono
            if (b.state === 'CHASE' || b.state === 'DORMANT') this._face(dx, dz);
            this._animate(dt);
            this._applyQuake(dt);
            this._updateHud();
        }

        /** Acorda do trono: levanta com o golpe 'Levantar' (rugido ao ficar de pé). */
        _wake() {
            const b = this.boss;
            if (!b || b.state !== 'SEATED') return;
            b.state = 'RISING';
            this._startAct('Levantar');
            this._toast('O Rei Demônio desperta!', 'red');
        }

        /** Tremor: sacode a câmera e o corpo do rei durante o rugido, e depois assenta. */
        _applyQuake(dt) {
            const b = this.boss;
            const root = b.parts.root;
            if (this._quake > 0) {
                this._quake -= dt;
                const k = Math.max(0, Math.min(1, this._quake / 0.8));
                const amp = 0.12 * (0.5 + 0.5 * k);
                root.position.set(b.pos.x + (Math.random() - 0.5) * amp, b.pos.y, b.pos.z + (Math.random() - 0.5) * amp);
                const cam = (typeof Game !== 'undefined') ? Game.camera : null;
                if (cam) {
                    cam.position.x += (Math.random() - 0.5) * 0.3 * k;
                    cam.position.y += (Math.random() - 0.5) * 0.3 * k;
                }
            } else {
                root.position.copy(b.pos);
            }
        }

        // ------------------------------------------------------------------
        // Decisão e golpes
        // ------------------------------------------------------------------
        _chooseAction(dt, dist) {
            const b = this.boss;
            const P_ = PHASES[b.phase - 1];
            if (dist <= DEF.attackRange && b.atkCd <= 0) {
                // Rugido só a partir da fase 2
                const pool = ['Garra', 'Esmagar', 'Mordida', 'Combo de garras'];
                if (b.phase >= 2) pool.push('Rugido');
                this._startAct(pool[Math.floor(Math.random() * pool.length)]);
            } else if (dist > DEF.attackRange * 0.8) {
                b.moving = true;
                this._moveToward(this.player.position.x, this.player.position.z, P_.speed, dt);
            } else {
                b.moving = false;
            }
        }

        _startAct(name) {
            const b = this.boss;
            b.act = { name, seq: SEQ[name], idx: 0, t: 0, from: Object.assign({}, b.pose) };
            b.moving = false;
        }

        _runAct(dt) {
            const b = this.boss;
            const a = b.act;
            a.t += dt;
            const seg = a.seq[a.idx];
            const k = Math.min(a.t / seg[0], 1);
            const m = k * k * (3 - 2 * k);
            const pose = {};
            for (const n of POSE_KEYS) {
                const from = a.from[n], to = seg[1][n];
                pose[n] = from.map((v, i) => v + (to[i] - v) * m);
            }
            b.pose = pose;
            if (k >= 1) {
                if (seg[2]) this._event(seg[2]);
                a.idx++;
                a.t = 0;
                a.from = pose;
                if (a.idx >= a.seq.length) this._endAct(PHASES[b.phase - 1].atkCd * 0.7);
            }
        }

        _endAct(cd) {
            const b = this.boss;
            b.act = null;
            b.atkCd = cd;
        }

        /** Momento do dano de cada golpe: só acerta se a parte do corpo chegar perto do jogador. */
        _event(name) {
            const b = this.boss, J = b.parts.J;
            switch (name) {
                case 'garra':
                    if (this._partHits(J.maoD, DEF.clawReach)) this._hitPlayer(DEF.clawDamage);
                    break;
                case 'corte': {
                    const hit = this._partHits(J.maoD, DEF.clawReach) || this._partHits(J.maoE, DEF.clawReach);
                    if (hit) this._hitPlayer(DEF.comboDamage);
                    break;
                }
                case 'esmagar':
                    this._spawnRing(b.pos, 5.5, 0.6);
                    if (this._partHits(J.peE, DEF.slamReach) || this._partHits(J.peD, DEF.slamReach)) this._hitPlayer(DEF.slamDamage);
                    break;
                case 'mordida':
                    if (this._partHits(J.cab, DEF.biteReach)) this._hitPlayer(DEF.biteDamage);
                    break;
                case 'levantar':
                    b.roarT = 0.8;
                    this._quake = DEF.quakeTime;
                    this._spawnRing(b.pos, 8, 0.9);
                    if (typeof Game !== 'undefined') Game.spawnParticles?.(b.pos, 0x9a7a5a, 30);
                    break;
                case 'rugido':
                    b.roarT = 0.8;
                    this._spawnRing(b.pos, DEF.roarRadius, 0.7);
                    if (this._distToPlayer() <= DEF.roarRadius) this._hitPlayer(DEF.roarDamage);
                    break;
            }
        }

        _distToPlayer() {
            const b = this.boss, p = this.player.position;
            return Math.hypot(p.x - b.pos.x, p.z - b.pos.z);
        }

        /** Acerto real: a parte do corpo precisa estar perto do jogador (plano horizontal e altura). */
        _partHits(obj, reach) {
            const v = new THREE.Vector3();
            obj.updateMatrixWorld(true);
            obj.getWorldPosition(v);
            const px = this.player.position.x - v.x, pz = this.player.position.z - v.z;
            // Compara com o peito do jogador (≈1 unidade acima do chão)
            const h = Math.abs(v.y - (this.player.position.y + 1.0));
            return Math.hypot(px, pz) <= reach && h < 2.8;
        }

        _hitPlayer(amount) {
            const applied = this.player.takeDamage(amount, this.boss.pos);
            if (applied && typeof this.onPlayerHit === 'function') this.onPlayerHit(amount);
        }

        // ------------------------------------------------------------------
        // Movimento (fica na sala: não ultrapassa o limite da âncora)
        // ------------------------------------------------------------------
        _moveToward(tx, tz, speed, dt) {
            const b = this.boss;
            const dx = tx - b.pos.x, dz = tz - b.pos.z;
            const d = Math.hypot(dx, dz);
            if (d < 0.05) return;
            this._moveBy((dx / d) * speed * dt, (dz / d) * speed * dt);
        }

        _moveBy(mx, mz) {
            const b = this.boss;
            let nx = b.pos.x + mx, nz = b.pos.z + mz;
            const hx = nx - b.home.x, hz = nz - b.home.z;
            const hd = Math.hypot(hx, hz);
            if (hd > DEF.leash) {
                nx = b.home.x + (hx / hd) * DEF.leash;
                nz = b.home.z + (hz / hd) * DEF.leash;
            }
            if (this.world && typeof this.world.resolveRadius === 'function') {
                const r = this.world.resolveRadius(nx, nz, DEF.bodyRadius);
                nx = r.x; nz = r.z;
            }
            b.pos.x = nx;
            b.pos.z = nz;
            // Desce da base do trono aos poucos (sem salto)
            const ty = this.world.getTerrainHeight(nx, nz);
            b.pos.y = ty + Math.max(0, b.pos.y - ty) * 0.85;
            b.parts.root.position.copy(b.pos);
        }

        _face(dx, dz) {
            const b = this.boss;
            if (Math.hypot(dx, dz) < 0.01) return;
            const target = Math.atan2(dx, dz);
            let diff = target - b.rotY;
            while (diff < -Math.PI) diff += Math.PI * 2;
            while (diff > Math.PI) diff -= Math.PI * 2;
            b.rotY += diff * 0.15;
            b.parts.root.rotation.y = b.rotY;
        }

        // ------------------------------------------------------------------
        // Animação: aplica a pose atual nas juntas e a respiração
        // ------------------------------------------------------------------
        _animate() {
            const b = this.boss;
            const J = b.parts.J;
            const pose = b.pose;
            const t = b.animTime;
            const f = Math.sin(t * 2);

            for (const n of POSE_KEYS) {
                if (n === 'y' || n === 'z') continue;
                const r = pose[n];
                if (J[n]) J[n].rotation.set(r[0], r[1], r[2]);
            }
            J.quadril.position.set(0, pose.y[0] + f * 0.025, pose.z[0]);
            // Caminhada: pernas alternam, braços balançam e o corpo sobe e desce a cada passo
            if (b.moving && !b.act) {
                const w = Math.sin(t * 7);
                J.cxE.rotation.x += w * 0.45;
                J.cxD.rotation.x -= w * 0.45;
                J.joE.rotation.x += Math.max(0, -w) * 0.6;
                J.joD.rotation.x += Math.max(0, w) * 0.6;
                J.coE.rotation.x -= w * 0.3;
                J.coD.rotation.x += w * 0.3;
                J.quadril.position.y += Math.abs(Math.cos(t * 7)) * 0.08;
            }
            J.peito.scale.setScalar(1 + f * 0.012);
            J.cab.rotation.y += Math.sin(t * 0.7) * 0.12 + (b.roarT > 0 ? Math.sin(t * 50) * 0.07 : 0);
            J.mand.rotation.x += f * 0.04;
            b.parts.eyeMat.color.setHex(b.phase >= 3 ? 0xff6a10 : 0xffb020);
        }

        _animateDeath(dt) {
            const b = this.boss;
            b.deathT += dt;
            const k = Math.min(1, b.deathT / 1.6);
            b.parts.root.rotation.x = k * 1.35;     // tomba para a frente
            b.parts.root.position.y = b.pos.y - k * 0.5;
            if (b.deathT > 3.5) b.parts.root.visible = false;
        }

        // ------------------------------------------------------------------
        // Combate contra o jogador
        // ------------------------------------------------------------------
        /** Mesmo contrato do EnemyManager: a arma do jogador acerta o monstro se estiver à frente. */
        checkPlayerAttack(playerPos, playerRot, range) {
            const b = this.boss;
            const kills = [];
            if (!b || !b.alive) return { hit: false, kills };

            const dx = b.pos.x - playerPos.x, dz = b.pos.z - playerPos.z;
            const dist = Math.hypot(dx, dz);
            if (dist >= range + DEF.bodyRadius) return { hit: false, kills };

            const fx = Math.sin(playerRot), fz = Math.cos(playerRot);
            const dot = (fx * dx + fz * dz) / (dist || 1);
            if (dot < 0.0) return { hit: false, kills };

            if (b.state === 'SEATED') this._wake();
            const dmg = typeof this.player.getAttackDamage === 'function' ? this.player.getAttackDamage() : 25;
            b.hp -= dmg;
            b.hitFlash = 0.12;
            this._moveBy(-(dx / (dist || 1)) * 0.25, -(dz / (dist || 1)) * 0.25);

            if (typeof Game !== 'undefined') {
                Game.showPopDamage?.(b.pos, dmg);
                Game.spawnParticles?.(b.pos, 0xef4444, 8);
            }
            if (typeof Sound !== 'undefined') {
                if (Sound.playEnemyHit) Sound.playEnemyHit('troll');
                else Sound.playHit?.();
            }

            if (b.hp <= 0) {
                b.hp = 0;
                kills.push({ enemy: b, rewards: this._die() });
            }
            return { hit: true, kills };
        }

        _die() {
            const b = this.boss;
            b.alive = false;
            b.state = 'DEAD';
            b.act = null;
            b.parts.hud.visible = false;
            // O anel dourado do chão some antes da queda
            const ring = b.parts.ring;
            if (ring) {
                b.parts.root.remove(ring);
                ring.geometry.dispose();
                ring.material.dispose();
                b.parts.ring = null;
            }
            b.deathT = 0;

            const xp = DEF.xp;
            let gold = DEF.goldMin + ((Math.random() * (DEF.goldMax - DEF.goldMin + 1)) | 0);
            if (this.player.goldBonusPct) gold = Math.round(gold * (1 + this.player.goldBonusPct));
            if (typeof this.player.gainXP === 'function') this.player.gainXP(xp);
            this.player.gold = (this.player.gold || 0) + gold;

            this._toast(`O Rei Demônio caiu! +${xp} XP · +${gold} ouro`, 'amber');
            if (typeof Game !== 'undefined') Game.spawnParticles?.(b.pos, 0xf59e0b, 30);
            const rewards = { xp, gold, type: 'rei_demonio' };
            if (typeof this.onDeath === 'function') this.onDeath(rewards);
            return rewards;
        }

        // ------------------------------------------------------------------
        // Efeitos e interface
        // ------------------------------------------------------------------
        _setPhase(ph) {
            const b = this.boss;
            b.phase = ph;
            if (ph === 2) this._toast('O Monstro solta um rugido de choque!', 'red');
            if (ph === 3) this._toast('O Rei Demônio enfurece-se!', 'red');
            if (ph === 3 && typeof Game !== 'undefined') Game.spawnParticles?.(b.pos, 0xff6a10, 24);
        }

        _spawnRing(pos, maxR, dur) {
            const m = new THREE.Mesh(
                new THREE.RingGeometry(0.8, 1.0, 48),
                new THREE.MeshBasicMaterial({ color: 0xff9b3d, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
            );
            m.rotation.x = -Math.PI / 2;
            m.position.set(pos.x, pos.y + 0.1, pos.z);
            this.scene.add(m);
            this._fx.push({ mesh: m, t: 0, dur, maxR });
        }

        _updateFx(dt) {
            for (let i = this._fx.length - 1; i >= 0; i--) {
                const f = this._fx[i];
                f.t += dt;
                const k = Math.min(1, f.t / f.dur);
                f.mesh.scale.setScalar(1 + k * (f.maxR - 1));
                f.mesh.material.opacity = 0.85 * (1 - k);
                if (k >= 1) {
                    this.scene.remove(f.mesh);
                    f.mesh.geometry.dispose();
                    f.mesh.material.dispose();
                    this._fx.splice(i, 1);
                }
            }
        }

        _updateHud() {
            const b = this.boss;
            if (!b || !b.alive) return;
            const k = Math.max(0.001, b.hp / b.maxHp);
            b.parts.barFg.scale.x = k;
            b.parts.barFg.position.x = -(1 - k) * 1.25;
            if (typeof Game !== 'undefined' && Game.camera) b.parts.hud.lookAt(Game.camera.position);
        }

        _toast(msg, color) {
            if (typeof Game !== 'undefined' && Game.showToast) Game.showToast(msg, color);
        }

        dispose() {
            const b = this.boss;
            if (b) {
                this.scene.remove(b.parts.root);
                b.parts.root.traverse((o) => {
                    if (o.geometry) o.geometry.dispose();
                    if (o.material) {
                        if (o.material.map && o.material.map !== _tex) o.material.map.dispose();
                        o.material.dispose();
                    }
                });
            }
            for (const f of this._fx) {
                this.scene.remove(f.mesh);
                f.mesh.geometry.dispose();
                f.mesh.material.dispose();
            }
            this._fx = [];
            this.boss = null;
        }
    }

    global.MonstroCavernaManager = MonstroCavernaManager;
    global.MONSTRO_CAVERNA_DEF = DEF;
})(typeof window !== 'undefined' ? window : globalThis);
