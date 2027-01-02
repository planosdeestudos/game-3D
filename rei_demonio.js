/**
 * rei_demonio.js — Chefe "Rei Demônio" (boss do Labirinto dos Monstros, mapId 6)
 *
 * Modelo procedural (armadura vermelha e preta, chifres, espada em chamas, capa).
 * Três fases por vida:
 *   Fase 1 (100–67%): golpe corpo a corpo com aviso (windup).
 *   Fase 2 (66–34%):  + onda de choque em volta (anel de dano).
 *   Fase 3 (33–0%):   + investida (dash) em direção ao jogador, mais rápido e mais agressivo.
 *
 * Depende de: THREE (global). Usado por labirinto.js.
 * API:
 *   const boss = new ReiDemonioManager(scene, world, player, { onPlayerHit, onDeath });
 *   await boss.spawn(x, z);
 *   boss.update(dt);
 *   boss.checkPlayerAttack(playerPos, playerRot, range) → { hit, kills }
 *   boss.dispose();
 */
(function (global) {
    'use strict';

    const DEF = {
        label: 'Rei Demônio',
        hp: 900,
        aggroRange: 22,        // distância para acordar
        leash: 14,             // não sai muito da sala
        attackRange: 4.6,      // alcance para iniciar o golpe
        hitReach: 5.6,         // alcance efetivo do golpe (com o corpo)
        bodyRadius: 1.8,
        damage: 45,            // golpe corpo a corpo
        shockDamage: 30,       // onda de choque (fase 2)
        shockRadius: 7.5,
        weaponReach: 2.0,      // raio de acerto da cabeça da maça (plano horizontal)
        dashDamage: 40,        // investida (fase 3)
        xp: 600,
        goldMin: 300,
        goldMax: 450
    };

    // Velocidade e cadência por fase (índice = fase - 1)
    const PHASES = [
        { speed: 2.6, atkCd: 1.7 },
        { speed: 3.2, atkCd: 1.3 },
        { speed: 3.9, atkCd: 1.0 }
    ];

    const _v = { x: 0, z: 0 };
    // Inclinação da espada em repouso (positivo = ponta para a frente)
    const SWORD_REST = 0.6;
    const c01 = (x) => Math.min(1, Math.max(0, x));
    const SWORD_LEAN = 0.2;          // inclinação lateral: a ponta vai para dentro do corpo, não para fora

    // ---------------------------------------------------------------------
    // MODELO
    // ---------------------------------------------------------------------
    // ---------------------------------------------------------------------
    // TEXTURAS PROCEDURAIS (canvas): aço, laca, couro queimado, osso, lâmina e tecido
    // ---------------------------------------------------------------------
    let _seed = 4242;
    const rnd = () => { _seed = (_seed * 16807) % 2147483647; return _seed / 2147483647; };

    function makeTex(size, draw, repeat) {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const g = c.getContext('2d');
        draw(g, size);
        const t = new THREE.CanvasTexture(c);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        if (repeat) t.repeat.set(repeat[0], repeat[1]);
        t.anisotropy = 4;
        return t;
    }

    function speckle(g, s, n, colorFn, maxR) {
        for (let i = 0; i < n; i++) {
            g.fillStyle = colorFn();
            g.beginPath();
            g.arc(rnd() * s, rnd() * s, 0.5 + rnd() * maxR, 0, Math.PI * 2);
            g.fill();
        }
    }

    function scratches(g, s, n, colorFn) {
        g.lineWidth = 1;
        for (let i = 0; i < n; i++) {
            g.strokeStyle = colorFn();
            const x = rnd() * s, y = rnd() * s, a = rnd() * Math.PI, l = 18 + rnd() * 60;
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
            g.stroke();
        }
    }

    function drawArmor(g, s) {
        g.fillStyle = '#2a1316';
        g.fillRect(0, 0, s, s);
        // Placas com bordas escuras e rebites
        g.lineWidth = 4;
        g.strokeStyle = 'rgba(0,0,0,0.7)';
        for (let y = 0; y < s; y += s / 2) for (let x = 0; x < s; x += s / 2) g.strokeRect(x + 4, y + 4, s / 2 - 8, s / 2 - 8);
        for (const [x, y] of [[s * 0.25, s * 0.25], [s * 0.75, s * 0.25], [s * 0.25, s * 0.75], [s * 0.75, s * 0.75]]) {
            const grd = g.createRadialGradient(x - 1, y - 1, 1, x, y, 5);
            grd.addColorStop(0, '#b8a79c'); grd.addColorStop(1, '#4a3f3a');
            g.fillStyle = grd;
            g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
        }
        // Sujeira, desgaste e arranhões
        speckle(g, s, 900, () => `rgba(${rnd() < 0.5 ? '0,0,0' : '90,40,40'},${0.15 + rnd() * 0.2})`, 1.6);
        scratches(g, s, 120, () => `rgba(200,190,190,${0.06 + rnd() * 0.14})`);
    }

    function drawLacquer(g, s) {
        g.fillStyle = '#6b1116';
        g.fillRect(0, 0, s, s);
        // Filigrana dourada discreta
        g.strokeStyle = 'rgba(184,134,11,0.45)';
        g.lineWidth = 1.5;
        for (let i = 0; i < 6; i++) {
            const y = (i + 0.5) * s / 6;
            g.beginPath();
            g.moveTo(0, y);
            g.bezierCurveTo(s * 0.3, y - 14, s * 0.6, y + 14, s, y);
            g.stroke();
        }
        speckle(g, s, 400, () => `rgba(30,0,0,${0.1 + rnd() * 0.15})`, 2);
        scratches(g, s, 40, () => `rgba(255,180,160,${0.05 + rnd() * 0.08})`);
    }

    function drawCharred(g, s) {
        g.fillStyle = '#1c0d0d';
        g.fillRect(0, 0, s, s);
        // Rachaduras com veias avermelhadas
        for (let i = 0; i < 26; i++) {
            let x = rnd() * s, y = rnd() * s;
            g.strokeStyle = rnd() < 0.5 ? 'rgba(120,20,10,0.55)' : 'rgba(0,0,0,0.8)';
            g.lineWidth = 0.8 + rnd() * 1.2;
            g.beginPath();
            g.moveTo(x, y);
            for (let k = 0; k < 6; k++) {
                x += (rnd() - 0.5) * 30;
                y += (rnd() - 0.5) * 30;
                g.lineTo(x, y);
            }
            g.stroke();
        }
        speckle(g, s, 500, () => `rgba(${rnd() < 0.5 ? '0,0,0' : '60,30,20'},${0.2 + rnd() * 0.25})`, 2.2);
    }

    function drawBone(g, s) {
        g.fillStyle = '#5a4636';
        g.fillRect(0, 0, s, s);
        // Estrias longitudinais do chifre
        for (let x = 0; x < s; x += 3) {
            g.fillStyle = `rgba(${rnd() < 0.5 ? '255,235,210' : '0,0,0'},${0.05 + rnd() * 0.12})`;
            g.fillRect(x, 0, 1 + rnd() * 2, s);
        }
        speckle(g, s, 200, () => `rgba(20,12,8,${0.2 + rnd() * 0.2})`, 2);
    }

    function drawBlade(g, s) {
        g.fillStyle = '#7d828d';
        g.fillRect(0, 0, s, s);
        // Aço escovado (riscos longos e finos)
        for (let i = 0; i < 160; i++) {
            g.strokeStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '30,34,40'},${0.05 + rnd() * 0.15})`;
            g.lineWidth = 0.6 + rnd();
            const y = rnd() * s;
            g.beginPath();
            g.moveTo(0, y);
            g.lineTo(s, y + (rnd() - 0.5) * 4);
            g.stroke();
        }
        // Runa gravada no centro
        g.strokeStyle = 'rgba(40,20,20,0.6)';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(s * 0.5, s * 0.2); g.lineTo(s * 0.5, s * 0.8);
        g.moveTo(s * 0.4, s * 0.35); g.lineTo(s * 0.6, s * 0.35);
        g.stroke();
    }

    function drawCloth(g, s) {
        g.fillStyle = '#15070b';
        g.fillRect(0, 0, s, s);
        // Trama diagonal do tecido
        g.strokeStyle = 'rgba(0,0,0,0.35)';
        g.lineWidth = 1;
        for (let i = -s; i < s * 2; i += 4) {
            g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke();
            g.beginPath(); g.moveTo(i, s); g.lineTo(i + s, 0); g.stroke();
        }
        // Rasgos e manchas escuras
        for (let i = 0; i < 14; i++) {
            g.fillStyle = `rgba(0,0,0,${0.3 + rnd() * 0.4})`;
            const x = rnd() * s, y = rnd() * s;
            g.beginPath();
            g.moveTo(x, y);
            for (let k = 0; k < 5; k++) g.lineTo(x + (rnd() - 0.5) * 26, y + (rnd() - 0.5) * 26);
            g.closePath();
            g.fill();
        }
        speckle(g, s, 300, () => `rgba(80,20,30,${0.1 + rnd() * 0.12})`, 1.5);
    }

    const TEX = {
        armor: makeTex(256, drawArmor, [1, 1]),
        lacquer: makeTex(256, drawLacquer, [1, 1]),
        charred: makeTex(256, drawCharred, [1, 1]),
        bone: makeTex(256, drawBone, [1, 2]),
        blade: makeTex(256, drawBlade, [1, 1]),
        cloth: makeTex(256, drawCloth, [1, 1])
    };

    function buildMesh() {
        const root = new THREE.Group();
        const mat = {
            armor: new THREE.MeshStandardMaterial({ map: TEX.armor, bumpMap: TEX.armor, bumpScale: 0.03, roughness: 0.5, metalness: 0.45 }),
            trim: new THREE.MeshStandardMaterial({ map: TEX.lacquer, roughness: 0.38, metalness: 0.35, emissive: 0x2a0000, emissiveIntensity: 0.6 }),
            dark: new THREE.MeshStandardMaterial({ map: TEX.charred, bumpMap: TEX.charred, bumpScale: 0.04, roughness: 0.85, metalness: 0.08 }),
            horn: new THREE.MeshStandardMaterial({ map: TEX.bone, bumpMap: TEX.bone, bumpScale: 0.05, roughness: 0.6, metalness: 0.05 }),
            eye: new THREE.MeshStandardMaterial({ color: 0xff3b1f, emissive: 0xff2200, emissiveIntensity: 1.6 }),
            blade: new THREE.MeshStandardMaterial({ map: TEX.blade, color: 0xffffff, roughness: 0.4, metalness: 0.15, emissive: 0x1a1a22, emissiveIntensity: 0.6 }),
            edge: new THREE.MeshStandardMaterial({ color: 0xff4d1a, emissive: 0xff3300, emissiveIntensity: 1.2 }),
            cape: new THREE.MeshStandardMaterial({ map: TEX.cloth, roughness: 0.95, metalness: 0.02, side: THREE.DoubleSide }),
            ring: new THREE.MeshStandardMaterial({ color: 0xff2a00, emissive: 0xff2200, emissiveIntensity: 1.1, transparent: true, opacity: 0.7 })
        };
        const add = (geo, m, x, y, z, parent) => {
            const o = new THREE.Mesh(geo, m);
            o.position.set(x, y, z);
            o.castShadow = true;
            (parent || root).add(o);
            return o;
        };
        // Sólido de revolução: pontos [raio, y] em ordem crescente de y
        const lathe = (pts, m, x, y, z, parent, sx = 1, sy = 1, sz = 1) => {
            const geo = new THREE.LatheGeometry(pts.map(([r, yy]) => new THREE.Vector2(r, yy)), 28);
            const o = add(geo, m, x, y, z, parent);
            o.scale.set(sx, sy, sz);
            return o;
        };
        // Tubo curvo que segue uma lista de pontos (chifres, espinhos, guarda da espada)
        const tube = (pts, radius, m, parent) => {
            const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
            return add(new THREE.TubeGeometry(curve, 24, radius, 10, false), m, 0, 0, 0, parent);
        };

        // ----- Pernas (pivô no quadril) -----
        const makeLeg = (x) => {
            const hip = new THREE.Group();
            hip.position.set(x, 2.1, 0);
            root.add(hip);
            lathe([[0.24, -1.0], [0.34, -0.7], [0.38, -0.35], [0.36, 0.0]], mat.armor, 0, 0, 0, hip);     // coxa
            lathe([[0.17, -1.92], [0.22, -1.6], [0.26, -1.25], [0.25, -1.0]], mat.dark, 0, 0, 0, hip);    // canela
            add(new THREE.SphereGeometry(0.38, 14, 10), mat.dark, 0, -2.0, 0.12, hip).scale.set(1, 0.6, 1.4); // casco
            return hip;
        };
        const legL = makeLeg(-0.5);
        const legR = makeLeg(0.5);

        // Quadril
        lathe([[0.5, 0.0], [0.62, 0.25], [0.66, 0.45], [0.6, 0.55]], mat.dark, 0, 2.05, 0);

        // ----- Torso (pivô na cintura) -----
        const torso = new THREE.Group();
        torso.position.set(0, 2.2, 0);
        root.add(torso);
        lathe([[0.6, 0.0], [0.78, 0.2], [0.86, 0.55], [0.98, 1.0], [1.02, 1.35], [0.92, 1.7], [0.72, 1.92], [0.4, 2.0]],
            mat.armor, 0, 0, 0, torso, 1.2, 1, 0.86);
        // Cinto de couro com fivela
        lathe([[0.8, 0.1], [0.9, 0.2], [0.9, 0.3], [0.8, 0.4]], mat.dark, 0, 0.0, 0, torso, 1.3, 1, 0.92);
        add(new THREE.BoxGeometry(0.28, 0.24, 0.1), mat.trim, 0, 0.25, 0.85, torso);
        // Peitoral de laca vermelha
        add(new THREE.SphereGeometry(0.5, 20, 14), mat.trim, 0, 1.2, 0.92, torso).scale.set(0.95, 1.1, 0.24);
        add(new THREE.SphereGeometry(0.11, 12, 8), mat.edge, 0, 1.2, 1.02, torso);    // gema no peito
        // Gola
        add(new THREE.TorusGeometry(0.66, 0.13, 12, 28), mat.dark, 0, 2.0, 0, torso).rotation.x = Math.PI / 2;

        // ----- Ombreiras com espinhos curvos -----
        for (const sx of [-1, 1]) {
            add(new THREE.SphereGeometry(0.78, 18, 12), mat.armor, sx * 1.42, 1.78, 0, torso).scale.set(1, 0.72, 1);
            add(new THREE.SphereGeometry(0.92, 18, 12), mat.dark, sx * 1.42, 1.62, 0, torso).scale.set(1, 0.28, 1);
            tube([[sx * 1.42, 2.35, 0.25], [sx * 1.7, 2.85, 0.2], [sx * 1.95, 3.35, 0.05]], 0.1, mat.horn, torso);
            tube([[sx * 1.42, 2.3, -0.2], [sx * 1.8, 2.7, -0.3], [sx * 2.0, 3.1, -0.5]], 0.09, mat.horn, torso);
        }

        // ----- Braços (pivôs nos ombros) -----
        const makeArm = (sx) => {
            const arm = new THREE.Group();
            arm.position.set(sx * 1.45, 1.7, 0);
            torso.add(arm);
            lathe([[0.2, -1.3], [0.3, -0.9], [0.34, -0.45], [0.3, 0.0]], mat.armor, 0, 0, 0, arm);        // braço
            lathe([[0.25, -2.0], [0.28, -1.6], [0.32, -1.25], [0.3, -1.05]], mat.trim, 0, 0, 0, arm);     // braçadeira
            add(new THREE.SphereGeometry(0.26, 14, 10), mat.dark, 0, -2.15, 0, arm).scale.set(1, 1.1, 0.9); // mão
            for (let i = -1; i <= 1; i++) {                                                               // garras
                const c = add(new THREE.ConeGeometry(0.06, 0.36, 8), mat.horn, i * 0.11, -2.42, 0.06, arm);
                c.rotation.x = Math.PI;
            }
            return arm;
        };
        const armL = makeArm(-1);
        const armR = makeArm(1);

        // ----- Espada grande (mão direita) -----
        // Maça demoníaca de ouro: cabo de ferro com couro, cabeça de ouro antigo com flanges, espinhos e núcleo em brasa
        const goldTex = makeTex(256, (g, s) => {
            g.fillStyle = '#a8780e'; g.fillRect(0, 0, s, s);
            for (let i = 0; i < 380; i++) {
                g.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,236,150' : '70,40,5'},${0.05 + Math.random() * 0.14})`;
                g.lineWidth = 0.6 + Math.random() * 1.4;
                const x = Math.random() * s, y = Math.random() * s;
                g.beginPath(); g.arc(x, y, 4 + Math.random() * 30, Math.random() * 3, Math.random() * 3 + 1.2); g.stroke();
            }
            for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(120,10,0,${0.2 + Math.random() * 0.3})`; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 1 + Math.random() * 3, 0, Math.PI * 2); g.fill(); }
        }, [1, 1]);
        const leather = new THREE.MeshStandardMaterial({ map: makeTex(128, (g, s) => {
            g.fillStyle = '#3b2616'; g.fillRect(0, 0, s, s);
            g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 3;
            for (let i = -s; i < s * 2; i += 14) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke(); }
        }, [1, 3]), roughness: 0.7, metalness: 0.0 });
        const gold = new THREE.MeshStandardMaterial({ map: goldTex, color: 0xffd27a, roughness: 0.3, metalness: 0.6, emissive: 0x2a0e00, emissiveIntensity: 0.6 });
        const iron = new THREE.MeshStandardMaterial({ color: 0x2c2d33, roughness: 0.5, metalness: 0.6 });
        const hellGlow = new THREE.MeshBasicMaterial({ color: 0xff2a1a });

        const weapon = new THREE.Group();
        weapon.position.set(0, -2.15, 0.1);
        weapon.rotation.x = SWORD_REST;   // maça inclinada para a frente, na altura do peito
        weapon.rotation.z = SWORD_LEAN;
        armR.add(weapon);
        // Cabo de ferro negro com punho de couro e anéis
        lathe([[0.0, -0.75], [0.09, -0.7], [0.07, -0.5], [0.07, 0.3], [0.065, 1.4], [0.07, 2.0], [0.09, 2.15], [0.0, 2.2]], iron, 0, 0, 0, weapon);
        add(new THREE.CylinderGeometry(0.095, 0.095, 0.95, 16), leather, 0, 0, 0, weapon);   // punho centrado na mão
        add(new THREE.TorusGeometry(0.1, 0.022, 6, 16), gold, 0, -0.48, 0, weapon).rotation.x = Math.PI / 2;
        add(new THREE.TorusGeometry(0.1, 0.022, 6, 16), gold, 0, 0.48, 0, weapon).rotation.x = Math.PI / 2;
        add(new THREE.SphereGeometry(0.14, 14, 10), gold, 0, -0.62, 0, weapon);                           // pomo de ouro
        // Colar que liga o cabo à cabeça
        add(new THREE.CylinderGeometry(0.16, 0.2, 0.3, 14), gold, 0, 2.05, 0, weapon);
        // Cabeça esférica com flanges verticais
        const headY = 2.6;
        add(new THREE.SphereGeometry(0.36, 20, 16), gold, 0, headY, 0, weapon);
        for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            const fl = add(new THREE.BoxGeometry(0.07, 0.95, 0.16), gold, Math.cos(a) * 0.36, headY, Math.sin(a) * 0.36, weapon);
            fl.rotation.y = -a;
        }
        // Espinhos de ouro saindo da cabeça
        for (let i = 0; i < 9; i++) {
            const phi = 0.35 + (i % 3) * 0.6, th = (i / 9) * Math.PI * 2 + (i % 2) * 0.3;
            const d = new THREE.Vector3(Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th));
            const spike = add(new THREE.ConeGeometry(0.06, 0.34, 6), gold, d.x * 0.5, headY + d.y * 0.5, d.z * 0.5, weapon);
            spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
        }
        // Rosto demoníaco: chifres e olhos em brasa na frente da cabeça
        for (const sx of [-1, 1]) {
            const horn = add(new THREE.ConeGeometry(0.07, 0.5, 8), gold, sx * 0.22, headY + 0.45, 0.05, weapon);
            horn.rotation.z = sx * -0.6;
            add(new THREE.SphereGeometry(0.05, 8, 6), hellGlow, sx * 0.13, headY + 0.08, 0.32, weapon);
        }
        // Anel de runas em brasa no equador e núcleo incandescente
        add(new THREE.TorusGeometry(0.37, 0.02, 6, 32), hellGlow, 0, headY, 0, weapon).rotation.x = Math.PI / 2;
        add(new THREE.SphereGeometry(0.1, 10, 8), hellGlow, 0, headY + 0.38, 0.05, weapon);

        // ----- Cabeça (pivô no pescoço) -----
        const head = new THREE.Group();
        head.position.set(0, 2.05, 0);
        torso.add(head);
        add(new THREE.SphereGeometry(0.62, 22, 16), mat.dark, 0, 0.5, 0, head).scale.set(0.92, 1.05, 1.0); // crânio
        add(new THREE.SphereGeometry(0.5, 16, 10), mat.armor, 0, 0.84, 0.3, head).scale.set(1.35, 0.22, 0.6); // arcada
        add(new THREE.SphereGeometry(0.5, 16, 12), mat.dark, 0, 0.02, 0.22, head).scale.set(0.95, 0.5, 0.9);    // mandíbula
        for (const x of [-0.2, -0.07, 0.07, 0.2]) {
            add(new THREE.ConeGeometry(0.035, 0.18, 6), mat.horn, x, 0.12, 0.6, head);                       // dentes
        }
        for (const sx of [-1, 1]) {
            add(new THREE.SphereGeometry(0.12, 12, 8), mat.eye, sx * 0.23, 0.5, 0.56, head).scale.set(1.6, 0.55, 0.7); // olho em brasa
            tube([[sx * 0.45, 0.95, -0.05], [sx * 0.72, 1.25, 0.0], [sx * 0.82, 1.6, -0.15], [sx * 0.7, 1.9, -0.42]], 0.17, mat.horn, head); // chifre
            tube([[sx * 0.45, 0.0, 0.45], [sx * 0.6, 0.15, 0.6], [sx * 0.5, 0.45, 0.7]], 0.06, mat.horn, head); // presa
        }

        // ----- Capa com dobras e pontas rasgadas -----
        const cape = new THREE.Group();
        cape.position.set(0, 1.85, -0.8);
        torso.add(cape);
        const cg = new THREE.PlaneGeometry(2.7, 4.2, 14, 16);
        const cpos = cg.attributes.position;
        for (let i = 0; i < cpos.count; i++) {
            const x = cpos.getX(i), y = cpos.getY(i);
            cpos.setZ(i, Math.sin(x * 2.2 + y * 0.9) * 0.1 - Math.max(0, -y - 1.2) * 0.04);
            if (y < -1.95) cpos.setY(i, y - rnd() * 0.35);  // pontas rasgadas
        }
        cg.computeVertexNormals();
        const capeMesh = add(cg, mat.cape, 0, -2.1, 0, cape);
        capeMesh.rotation.x = 0.04;

        // Anel vermelho no chão (marca o território)
        const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 2.8, 48), mat.ring);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.05;
        root.add(ring);

        // Barra de vida e nome (olham para a câmera)
        const hud = new THREE.Group();
        hud.position.set(0, 7.4, 0);   // acima dos chifres e da maça
        root.add(hud);
        const barBg = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.24), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.8, depthWrite: false }));
        const barFg = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.16), new THREE.MeshBasicMaterial({ color: 0xdc2626, depthWrite: false }));
        barFg.position.z = 0.01;
        hud.add(barBg, barFg);
        const nameSprite = makeNameSprite(DEF.label);
        nameSprite.position.set(0, 0.5, 0);
        nameSprite.material.depthTest = false;   // o nome nunca fica escondido dentro da cabeça
        nameSprite.renderOrder = 10;
        hud.add(nameSprite);

        return {
            root, legL, legR, torso, head, armL, armR, weapon, cape, ring, hud, barBg, barFg,
            eyeMat: mat.eye, edgeMat: mat.edge, trimMat: mat.trim, mats: mat
        };
    }

    function makeNameSprite(text) {
        const c = document.createElement('canvas');
        c.width = 512; c.height = 96;
        const g = c.getContext('2d');
        g.font = 'bold 52px serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillRect(0, 0, 512, 96);
        g.fillStyle = '#fca5a5';
        g.fillText(text, 256, 50);
        const tex = new THREE.CanvasTexture(c);
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
        sprite.scale.set(3.2, 0.6, 1);
        return sprite;
    }

    // ---------------------------------------------------------------------
    // GERENCIADOR
    // ---------------------------------------------------------------------
    class ReiDemonioManager {
        constructor(scene, world, player, options = {}) {
            this.scene = scene;
            this.world = world;
            this.player = player;
            this.onPlayerHit = options.onPlayerHit || null;
            this.onDeath = options.onDeath || null;
            this.boss = null;
            this._fx = [];
        }

        async spawn(x, z) {
            const parts = buildMesh();
            const y = this.world.getTerrainHeight(x, z);
            const pos = new THREE.Vector3(x, y, z);
            const home = pos.clone();
            parts.root.position.copy(pos);
            parts.root.rotation.y = Math.PI; // começa de frente para o corredor de entrada
            this.scene.add(parts.root);

            this.boss = {
                parts,
                pos,
                home,
                hp: DEF.hp,
                maxHp: DEF.hp,
                phase: 1,
                state: 'DORMANT',   // DORMANT | CHASE | DEAD
                atkCd: 0,
                specialCd: 4,
                act: null,          // ação em andamento: melee | shock | dash
                animTime: 0,
                moving: false,
                hitFlash: 0,
                alive: true,
                deathT: 0,
                rotY: parts.root.rotation.y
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
            if (b.atkCd > 0) b.atkCd -= dt;
            if (b.specialCd > 0) b.specialCd -= dt;

            const pp = this.player.position;
            const dx = pp.x - b.pos.x, dz = pp.z - b.pos.z;
            const dist = Math.hypot(dx, dz);

            // Fase conforme a vida restante
            const r = b.hp / b.maxHp;
            const ph = r <= 0.33 ? 3 : (r <= 0.66 ? 2 : 1);
            if (ph !== b.phase) this._setPhase(ph);

            if (b.state === 'DORMANT') {
                b.moving = false;
                if (dist < DEF.aggroRange) {
                    b.state = 'CHASE';
                    this._toast('O Rei Demônio acordou!', 'red');
                }
            } else if (b.act) {
                this._runAct(dt, dx, dz, dist);
            } else {
                // Jogador fugiu da sala: o rei volta a dormir
                if (dist > 30) {
                    b.state = 'DORMANT';
                    b.moving = false;
                    this._moveToward(b.home.x, b.home.z, 3, dt);
                } else {
                    this._chooseAction(dt, dx, dz, dist);
                }
            }

            this._face(dx, dz);
            this._animate(dt);
            this._updateHud();
        }

        // ------------------------------------------------------------------
        // Decisão e ações
        // ------------------------------------------------------------------
        _chooseAction(dt, dx, dz, dist) {
            const b = this.boss;
            const P = PHASES[b.phase - 1];
            if (b.phase >= 3 && b.specialCd <= 0 && dist > 5 && dist < 16) {
                this._startAct('dash');
            } else if (b.phase >= 2 && b.specialCd <= 0 && dist <= 9) {
                this._startAct('shock');
            } else if (dist <= DEF.attackRange && b.atkCd <= 0) {
                this._startAct(this._pickMelee(b.phase));
            } else if (dist > DEF.attackRange * 0.8) {
                b.moving = true;
                this._moveToward(this.player.position.x, this.player.position.z, P.speed, dt);
            } else {
                b.moving = false;
            }
        }

        /** Sorteia o golpe corpo a corpo: a fase 3 libera o ataque máximo. */
        _pickMelee(phase) {
            const pool = ['melee', 'downcut', 'sideslash', 'xcut', 'combo'];
            if (phase >= 3) pool.push('maxatk');
            return pool[Math.floor(Math.random() * pool.length)];
        }

        _startAct(type) {
            const b = this.boss;
            b.act = { type, t: 0, hit: false, hit2: false, hits: [false, false, false], stage: 'wind', runT: 0, dirX: 0, dirZ: 0 };
            b.moving = false;
            if (type === 'shock') b.specialCd = 7;
            if (type === 'dash') b.specialCd = 5.5;
        }

        _runAct(dt, dx, dz, dist) {
            const b = this.boss;
            const a = b.act;
            const P = PHASES[b.phase - 1];
            a.t += dt;

            if (a.type === 'melee') {
                // Aviso de 0,45 s, depois o golpe
                if (a.t >= 0.45 && !a.hit) {
                    a.hit = true;
                    if (this._weaponHits()) this._hitPlayer(DEF.damage);
                }
                if (a.t >= 0.75) this._endAct(P.atkCd);
            } else if (a.type === 'shock') {
                // Braços erguidos, depois o anel de choque
                if (a.t >= 0.8 && !a.hit) {
                    a.hit = true;
                    this._spawnRing(b.pos, DEF.shockRadius, 0.6);
                    if (dist <= DEF.shockRadius) this._hitPlayer(DEF.shockDamage);
                }
                if (a.t >= 1.0) this._endAct(P.atkCd);
            } else if (a.type === 'dash') {
                if (a.stage === 'wind') {
                    // Agacha e trava a direção do ataque
                    if (a.t >= 0.9) {
                        a.stage = 'run';
                        const d = Math.hypot(dx, dz) || 1;
                        a.dirX = dx / d;
                        a.dirZ = dz / d;
                    }
                } else {
                    a.runT += dt;
                    const step = 14 * dt;
                    this._moveBy(a.dirX * step, a.dirZ * step);
                    const px = this.player.position.x - b.pos.x, pz = this.player.position.z - b.pos.z;
                    if (!a.hit && Math.hypot(px, pz) < 2.4) {
                        a.hit = true;
                        this._hitPlayer(DEF.dashDamage);
                    }
                    if (a.runT >= 0.55) this._endAct(P.atkCd * 0.7);
                }
            } else if (a.type === 'downcut') {
                // Corte para baixo: a maça despenca da altura da cabeça até o chão, à frente
                if (a.t >= 0.46 && !a.hit) { a.hit = true; if (this._weaponHits()) this._hitPlayer(DEF.damage * 1.0); }
                if (a.t >= 0.85) this._endAct(P.atkCd);
            } else if (a.type === 'sideslash') {
                // Corte horizontal da esquerda para a direita
                if (a.t >= 0.4 && !a.hit) { a.hit = true; if (this._weaponHits()) this._hitPlayer(DEF.damage * 0.8); }
                if (a.t >= 0.75) this._endAct(P.atkCd);
            } else if (a.type === 'xcut') {
                // Dois cortes diagonais formando um X (golpes aos 0,3 s e 0,6 s)
                if (a.t >= 0.3 && !a.hit) { a.hit = true; if (this._weaponHits()) this._hitPlayer(DEF.damage * 0.55); }
                if (a.t >= 0.6 && !a.hit2) { a.hit2 = true; if (this._weaponHits()) this._hitPlayer(DEF.damage * 0.55); }
                if (a.t >= 0.95) this._endAct(P.atkCd);
            } else if (a.type === 'combo') {
                // Três golpes seguidos: dois cortes laterais e uma pancada final mais forte
                const times = [0.3, 0.6, 0.95];
                for (let i = 0; i < 3; i++) {
                    if (a.t >= times[i] && !a.hits[i]) {
                        a.hits[i] = true;
                        if (this._weaponHits()) this._hitPlayer(DEF.damage * (i === 2 ? 0.75 : 0.45));
                    }
                }
                if (a.t >= 1.3) this._endAct(P.atkCd * 1.2);
            } else if (a.type === 'maxatk') {
                // Carga de 1,9 s com a arma erguida; golpe total que racha o chão
                if (a.t >= 1.9 && !a.hit) {
                    a.hit = true;
                    this._spawnRing(b.pos, DEF.shockRadius * 1.2, 0.9);
                    if (dist <= DEF.shockRadius * 1.1) this._hitPlayer(DEF.damage * 1.8);
                }
                if (a.t >= 2.5) this._endAct(P.atkCd * 1.5);
            }
        }

        _endAct(cd) {
            const b = this.boss;
            b.act = null;
            b.atkCd = cd;
        }

        /** Acerto real: a cabeça e o cabo da maça precisam estar perto do jogador (plano horizontal). */
        _weaponHits() {
            const b = this.boss, w = b.parts.weapon;
            w.updateMatrixWorld(true);
            const pts = [new THREE.Vector3(0, 2.6, 0), new THREE.Vector3(0, 1.2, 0)];
            for (const v of pts) {
                w.localToWorld(v);
                const px = this.player.position.x - v.x, pz = this.player.position.z - v.z;
                if (Math.hypot(px, pz) <= DEF.weaponReach) return true;
            }
            return false;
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
            // Limite da sala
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
            b.pos.y = this.world.getTerrainHeight(nx, nz);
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
        // Animação
        // ------------------------------------------------------------------
        _animate(dt) {
            const b = this.boss;
            const p = b.parts;
            const t = b.animTime;
            const a = b.act;
            const ease = (x) => Math.max(0, Math.min(1, x));

            // Respiração e capa
            p.torso.position.y = 2.3 + Math.sin(t * 1.6) * 0.02;
            p.cape.rotation.x = 0.15 + Math.sin(t * 2.2) * 0.06;
            p.eyeMat.emissiveIntensity = (b.phase >= 3 ? 2.2 : 1.6) + Math.sin(t * 3) * 0.25;

            // Pernas: andar ou parado
            if (b.moving && !a) {
                const s = Math.sin(t * 6);
                p.legL.rotation.x = s * 0.45;
                p.legR.rotation.x = -s * 0.45;
                p.armL.rotation.x = -s * 0.3;
                p.armR.rotation.x = s * 0.3;
            } else if (!a) {
                p.legL.rotation.x *= 0.8;
                p.legR.rotation.x *= 0.8;
                p.armL.rotation.x = -0.15 + Math.sin(t * 1.6) * 0.05;
                p.armR.rotation.x = -0.25 + Math.sin(t * 1.6 + 1) * 0.05;
            }
            p.weapon.rotation.x = SWORD_REST;

            // Zera rotações laterais fora dos golpes que as usam
            p.armR.rotation.z *= 0.85;
            p.torso.rotation.y *= 0.85;
            if (a && a.type === 'melee') {
                // Espada erguida (0–0,45 s) e golpe para baixo (0,45–0,75 s)
                const k = a.t < 0.45 ? ease(a.t / 0.45) : ease((a.t - 0.45) / 0.3);
                p.armR.rotation.x = a.t < 0.45 ? -2.7 * k : -2.7 + (2.7 + 1.1) * k;
                p.armL.rotation.x = -0.6 + 0.3 * k;
                p.torso.rotation.x = a.t < 0.45 ? -0.1 * k : -0.1 + 0.35 * k;
            } else if (a && a.type === 'shock') {
                const k = ease(a.t / 0.5);
                const fall = a.t > 0.8 ? ease((a.t - 0.8) / 0.2) : 0;
                p.armL.rotation.x = (-2.8 * k) * (1 - fall);
                p.armR.rotation.x = (-2.8 * k) * (1 - fall);
                p.torso.rotation.x = -0.15 * k;
            } else if (a && a.type === 'downcut') {
                // Maça erguida acima da cabeça e despencando para baixo, à frente do corpo
                if (a.t < 0.35) {
                    const k = ease(c01(a.t / 0.35));
                    p.armR.rotation.x = -3.0 * k;
                    p.armR.rotation.z = 0.15 * k;
                    p.torso.rotation.x = -0.25 * k;
                    p.armL.rotation.x = -0.5 * k;
                } else {
                    const k = ease(c01((a.t - 0.35) / 0.15));
                    p.armR.rotation.x = -3.0 + 3.8 * k;
                    p.armR.rotation.z = 0.15 * (1 - k);
                    p.torso.rotation.x = -0.25 + 0.55 * k;
                    p.armL.rotation.x = -0.5 + 0.2 * k;
                }
            } else if (a && a.type === 'sideslash') {
                // Arma na altura do peito, varrendo da esquerda para a direita
                const k = ease(c01(a.t / 0.4));
                p.armR.rotation.x = -1.3;
                p.armR.rotation.z = 1.0 - 2.0 * k;
                p.torso.rotation.y = 0.6 - 1.2 * k;
                p.armL.rotation.x = -0.5;
            } else if (a && a.type === 'xcut') {
                // Primeiro corte ↘ (esquerda-alto para direita-baixo), depois ↙
                if (a.t < 0.3) {
                    const k = ease(c01(a.t / 0.3));
                    p.armR.rotation.x = -2.2 + 1.6 * k;
                    p.armR.rotation.z = 0.9 - 1.8 * k;
                } else {
                    const k = ease(c01((a.t - 0.3) / 0.3));
                    p.armR.rotation.x = -0.6 - 1.6 * k;
                    p.armR.rotation.z = -0.9 + 1.8 * k;
                }
            } else if (a && a.type === 'combo') {
                // Corte (esq→dir), corte (dir→esq), pancada de cima
                if (a.t < 0.3) {
                    const k = ease(c01(a.t / 0.3));
                    p.armR.rotation.x = -1.4;
                    p.armR.rotation.z = 1.0 - 2.0 * k;
                    p.torso.rotation.y = 0.5 - 1.0 * k;
                } else if (a.t < 0.6) {
                    const k = ease(c01((a.t - 0.3) / 0.3));
                    p.armR.rotation.x = -1.4;
                    p.armR.rotation.z = -1.0 + 2.0 * k;
                    p.torso.rotation.y = -0.5 + 1.0 * k;
                } else {
                    const k = ease(c01((a.t - 0.6) / 0.35));
                    p.armR.rotation.x = -1.4 - 1.5 * k;
                    p.armR.rotation.z = 0;
                    p.torso.rotation.y = 0;
                    p.torso.rotation.x = 0.3 * k;
                }
            } else if (a && a.type === 'maxatk') {
                // Carga: ergue a arma com os dois braços e os olhos brilham; depois desce com força
                if (a.t < 1.9) {
                    const k = ease(c01(a.t / 1.3));
                    p.armR.rotation.x = -3.0 * k;
                    p.armL.rotation.x = -3.0 * k;
                    p.torso.rotation.x = -0.2 * k;
                    p.eyeMat.emissiveIntensity = 1.6 + 3 * k;
                } else {
                    const k = ease(c01((a.t - 1.9) / 0.15));
                    p.armR.rotation.x = -3.0 + 3.9 * k;
                    p.armL.rotation.x = -3.0 + 3.9 * k;
                    p.torso.rotation.x = -0.2 + 0.6 * k;
                    p.eyeMat.emissiveIntensity = 4.6;
                }
            } else if (a && a.type === 'dash') {
                if (a.stage === 'wind') {
                    const k = ease(a.t / 0.9);
                    p.torso.rotation.x = 0.5 * k;
                    p.armR.rotation.x = -1.2 * k;
                    p.armL.rotation.x = -1.2 * k;
                    p.legL.rotation.x = 0.4 * k;
                    p.legR.rotation.x = -0.4 * k;
                } else {
                    p.torso.rotation.x = 0.5;
                    p.armR.rotation.x = -1.2;
                    p.armL.rotation.x = -1.2;
                    const s = Math.sin(a.runT * 30);
                    p.legL.rotation.x = s * 0.8;
                    p.legR.rotation.x = -s * 0.8;
                }
            } else {
                p.torso.rotation.x *= 0.85;
            }

            // Flash de dano
            const flash = b.hitFlash > 0 ? 2.2 : 1;
            p.trimMat.emissiveIntensity = 0.6 * flash;
            p.edgeMat.emissiveIntensity = (b.phase >= 3 ? 1.8 : 1.2) * flash;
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
        /** Mesmo contrato do EnemyManager: a arma do jogador acerta o rei se estiver à frente. */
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

            const dmg = typeof this.player.getAttackDamage === 'function' ? this.player.getAttackDamage() : 25;
            b.hp -= dmg;
            b.hitFlash = 0.12;
            // Empurra um pouco para trás (peso do chefe é menor que o de um golpe)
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
            if (ph === 2) this._toast('O Rei Demônio invoca ondas de choque!', 'red');
            if (ph === 3) this._toast('O Rei Demônio entra em fúria!', 'red');
            if (ph === 3 && typeof Game !== 'undefined') Game.spawnParticles?.(b.pos, 0xff3300, 24);
        }

        _spawnRing(pos, maxR, dur) {
            const m = new THREE.Mesh(
                new THREE.RingGeometry(0.8, 1.0, 48),
                new THREE.MeshBasicMaterial({ color: 0xff3300, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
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
                b.parts.root.traverse(o => {
                    if (o.geometry) o.geometry.dispose();
                    if (o.material) {
                        if (o.material.map) o.material.map.dispose();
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

    global.ReiDemonioManager = ReiDemonioManager;
    global.REI_DEMONIO_DEF = DEF;
})(typeof window !== 'undefined' ? window : globalThis);
