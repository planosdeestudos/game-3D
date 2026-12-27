/**
 * dragao.js — Chefe: Dragão Vermelho
 * Ataques: mordida, sopro de fogo e (abaixo de 50% de vida) chuva de meteoros.
 * API igual à dos gerenciadores de inimigos (enemies, update, checkPlayerAttack, _killEnemy, dispose).
 */
(function (global) {
    'use strict';

    const CFG = {
        hp: 900, speed: 4.5, bite: 24, breath: 16, meteor: 22, lava: 9,
        body: 3.5, aggro: 36, leash: 30, home: { x: 0, z: -18 }, xp: 600, gold: 800
    };

    // Tempos dos ataques (s). Mordida: arma o bote, suspende, ataca (hit) e sacode a cabeça
    const BITE = { total: 1.05, wind: 0.3, strike: 0.38, hit: 0.5, shakeEnd: 0.75 };
    // Sopro: enche o peito até 'peak', solta o fogo em 'fire' e relaxa em 'relax'
    const BREATH = { total: 2.6, peak: 0.75, fire: 0.9, relax: 2.3 };
    const ROAR = 1.2; // rugido que chama os meteoros
    // Pernas: coxa, canela, altura do quadril, do tornozelo, tamanho e altura do passo
    const LEG = { thigh: 1.25, shin: 1.25, hip: 2.3, ankle: 0.18, stride: 1.6, lift: 0.6 };
    const HEAD_REST = new THREE.Vector3(0, 5.6, 4.8);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const smooth = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
    const EASE = { smooth, in: k => k * k * k, out: k => 1 - Math.pow(1 - k, 3) };

    /* ---------- Poses e quadros-chave ----------
     * bz/by/pitch: tronco · h*: cabeça (posição e giro) · jaw: boca · lift/sweep: asas
     * tail: cauda levantada · chest: peito cheio · glow: fogo na boca · paw*: pata que golpeia */
    const REST = {
        bz: 0, by: 0, pitch: 0, hx: 0, hy: HEAD_REST.y, hz: HEAD_REST.z, hp: 0, hyaw: 0, hroll: 0,
        jaw: 0, lift: 0, sweep: 0, tail: 0, chest: 0, glow: 0, pawZ: 0, pawY: 0
    };
    const pose = over => Object.assign({}, REST, over);

    /** keys = [[tempo, pose, curva de chegada], ...] */
    function sample(keys, t) {
        let i = 1;
        while (i < keys.length - 1 && t > keys[i][0]) i++;
        const [t0, a] = keys[i - 1], [t1, b, curve = 'smooth'] = keys[i];
        const k = EASE[curve](clamp((t - t0) / (t1 - t0), 0, 1));
        const out = {};
        for (const n in REST) out[n] = a[n] + (b[n] - a[n]) * k;
        return out;
    }

    function bitePose(t, aim) {
        const yaw = Math.atan2(aim.x, aim.z);
        const back = pose({ bz: -0.8, by: -0.35, pitch: -0.13, hx: -aim.x * 0.3, hy: 6.9, hz: 3.2, hp: 0.35, hyaw: yaw * 0.5,
            jaw: 0.85, lift: 0.85, sweep: -0.1, tail: 1.3, pawZ: 0.2, pawY: 0.9 });
        const hit = pose({ bz: 1.0, by: -0.25, pitch: 0.12, hx: aim.x, hy: aim.y, hz: aim.z, hp: aim.pitch, hyaw: yaw,
            lift: -0.25, sweep: 0.35, tail: -0.1, pawZ: 0.9 });
        const hold = Object.assign({}, hit, { bz: 0.8, hy: aim.y + 0.5, tail: 0.3, lift: 0 });
        const p = sample([[0, REST], [BITE.wind, back, 'out'], [BITE.strike, back], [BITE.hit, hit, 'in'],
            [BITE.shakeEnd, hold, 'out'], [BITE.total, REST]], t);
        if (t >= BITE.hit && t < BITE.shakeEnd) { // fecha a boca com força e sacode a presa
            const u = t - BITE.hit, fade = 1 - u / (BITE.shakeEnd - BITE.hit);
            p.hroll += Math.sin(u * 40) * 0.3 * fade;
            p.hx += Math.sin(u * 32) * 0.35 * fade;
            if (u < 0.1) p.jaw += Math.sin(u / 0.1 * Math.PI) * 0.2;
        }
        if (t > BITE.shakeEnd) p.pawY += Math.sin(clamp((t - BITE.shakeEnd) / (BITE.total - BITE.shakeEnd), 0, 1) * Math.PI) * 0.4;
        return p;
    }

    function breathPose(t) {
        const inhale = pose({ bz: -0.3, by: -0.1, pitch: -0.1, hy: 6.6, hz: 3.8, hp: -0.1, jaw: 0.2, lift: 0.5, tail: 0.6, chest: 0.6, glow: 0.35 });
        const full = pose({ bz: -0.6, by: -0.25, pitch: -0.15, hy: 7.0, hz: 3.4, hp: 0.25, jaw: 0.45, lift: 0.9, tail: 1.2, chest: 1, glow: 1 });
        const fire = pose({ bz: 0.5, by: -0.3, pitch: 0.08, hy: 4.4, hz: 5.9, hp: 0.18, jaw: 0.9, lift: 0.35, sweep: 0.25, tail: 0.8, chest: 0.25, glow: 0.8 });
        const p = sample([[0, REST], [0.35, inhale], [BREATH.peak, full], [BREATH.fire, fire, 'out'],
            [BREATH.relax, fire], [BREATH.total, REST]], t);
        if (t > BREATH.fire && t < BREATH.relax) { // varre de um lado para o outro e treme com a força
            const side = Math.sin((t - BREATH.fire) * 3.8) * 0.15 * smooth((BREATH.relax - t) / 0.2);
            p.hyaw += side; p.hx += side * 3;
            p.hy += Math.sin(t * 45) * 0.05;
            p.jaw += Math.sin(t * 38) * 0.06;
        }
        return p;
    }

    /** Mistura o rugido (cabeça para o céu, asas abertas) sobre a pose atual, sem parar o dragão */
    function addRoar(p, t, mix) {
        const w = smooth(t / 0.25) * smooth((ROAR - t) / 0.35) * mix;
        const roar = pose({ pitch: -0.1, hy: 7.4, hz: 3.7, hp: -0.65, jaw: 0.9 + Math.sin(t * 40) * 0.07,
            hroll: Math.sin(t * 22) * 0.12, lift: 1, tail: 1.2, chest: 0.5, glow: 0.3 });
        for (const n in REST) p[n] += (roar[n] - p[n]) * w;
    }

    const mat = (color, extra) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.7, flatShading: true }, extra));
    function add(p, geo, m, x, y, z) {
        const o = new THREE.Mesh(geo, m);
        o.position.set(x, y, z);
        o.castShadow = true;
        p.add(o);
        return o;
    }

    const neckCurve = new THREE.CubicBezierCurve3();
    /** Estica o pescoço do peito até a nuca, seguindo a posição e a rotação da cabeça */
    function updateNeck(neck, head) {
        const c = neckCurve;
        c.v0.set(0, 3.0, 2.1);
        c.v1.set(0, 4.4, clamp(head.position.z - 1.6, 2.2, 3.4));
        c.v2.set(0, 0, -1.8).applyEuler(head.rotation).add(head.position);
        c.v3.set(0, 0, -0.5).applyEuler(head.rotation).add(head.position);
        neck.forEach((n, i) => c.getPoint(i / (neck.length - 1), n.position));
    }

    /** Pernas com quadril, joelho e pé (o pé é animado por cinemática inversa) */
    function createLegs(g, ball, red, dark, bone) {
        const legs = [];
        for (const x of [-1.5, 1.5]) {
            for (const z of [1.5, -1.5]) {
                const hip = new THREE.Group();
                hip.position.set(x, LEG.hip, z);
                add(hip, ball, red, 0, 0, 0).scale.set(0.55, 0.75, 0.75);
                add(hip, new THREE.CylinderGeometry(0.5, 0.36, LEG.thigh, 6), red, 0, -LEG.thigh / 2, 0);
                const knee = new THREE.Group();
                knee.position.y = -LEG.thigh;
                add(knee, ball, red, 0, 0, 0).scale.setScalar(0.4);
                add(knee, new THREE.CylinderGeometry(0.36, 0.28, LEG.shin, 6), red, 0, -LEG.shin / 2, 0);
                const foot = new THREE.Group();
                foot.position.y = -LEG.shin;
                add(foot, new THREE.BoxGeometry(0.9, 0.35, 1.3), dark, 0, 0, 0.3);
                for (const c of [-0.28, 0, 0.28]) add(foot, new THREE.ConeGeometry(0.1, 0.4, 4), bone, c, -0.05, 1.1).rotation.x = Math.PI / 2;
                knee.add(foot);
                hip.add(knee);
                g.add(hip);
                // Trote: patas em diagonal andam juntas. bend: cotovelo dianteiro p/ trás, joelho traseiro p/ frente
                legs.push({ hip, knee, foot, x, z, offset: (x > 0) === (z > 0) ? 0 : 0.5, bend: z > 0 ? 1 : -1 });
            }
        }
        return legs;
    }

    function createDragonMesh() {
        const g = new THREE.Group();      // raiz, no chão (as pernas ficam aqui)
        const body = new THREE.Group();   // tronco, pescoço, cabeça, cauda e asas (balança ao andar)
        g.add(body);
        const red = mat(0xa3160f), dark = mat(0x4a0b08), belly = mat(0xe0902f, { emissive: 0xff3a00, emissiveIntensity: 0 }), bone = mat(0xe8dcc0);
        const eye = new THREE.MeshBasicMaterial({ color: 0xffe100 });
        const ball = new THREE.IcosahedronGeometry(1, 1);

        const torso = add(body, ball, red, 0, 2.6, 0);
        torso.scale.set(1.7, 1.5, 2.8);
        const chest = add(body, ball, belly, 0, 2.1, 0.3);
        chest.scale.set(1.35, 1.15, 2.4);
        for (let i = 0; i < 6; i++) add(body, new THREE.ConeGeometry(0.28, 0.9, 4), bone, 0, 4.2 - Math.abs(i - 2) * 0.12, 1.8 - i * 0.75);

        // Pescoço: segmentos reposicionados a cada quadro entre o peito e a nuca (ver updateNeck)
        const neck = [];
        for (let i = 0; i < 11; i++) {
            const n = add(body, ball, red, 0, 0, 0);
            n.scale.setScalar(1 - i * 0.038);
            neck.push(n);
        }
        const head = new THREE.Group();
        head.position.copy(HEAD_REST);
        head.rotation.order = 'YXZ';
        add(head, new THREE.BoxGeometry(1.5, 1.1, 1.5), red, 0, 0, 0);
        add(head, new THREE.BoxGeometry(1.1, 0.55, 1.4), red, 0, 0.05, 1.3);
        const jaw = new THREE.Group();    // dobradiça da mandíbula
        jaw.position.set(0, -0.45, 0.15);
        add(jaw, new THREE.BoxGeometry(1, 0.28, 1.6), dark, 0, -0.15, 0.8);
        head.add(jaw);
        for (const s of [-1, 1]) {
            add(head, new THREE.SphereGeometry(0.17, 8, 6), eye, s * 0.72, 0.25, 0.45);
            add(head, new THREE.ConeGeometry(0.25, 1.6, 6), bone, s * 0.55, 0.85, -0.7).rotation.x = -0.9;
            add(head, new THREE.ConeGeometry(0.09, 0.4, 4), bone, s * 0.38, -0.35, 1.85).rotation.x = Math.PI;
        }
        const glow = add(head, new THREE.SphereGeometry(0.5, 10, 8),
            new THREE.MeshBasicMaterial({ color: 0xffc238, transparent: true, opacity: 0.9 }), 0, -0.45, 1.5);
        glow.visible = false;
        body.add(head);
        updateNeck(neck, head);

        // Cauda: segmentos sobrepostos, para não abrir buracos ao balançar
        const tail = [];
        for (let i = 0; i < 17; i++) {
            const t = add(body, ball, Math.floor(i / 2) % 2 ? dark : red, 0, 2.4 - i * 0.1, -2.8 - i * 0.375);
            t.scale.setScalar(0.95 - i * 0.0425);
            tail.push(t);
        }
        add(tail[tail.length - 1], new THREE.ConeGeometry(1.8, 3.5, 4), bone, 0, 0, -1.5).rotation.x = -Math.PI / 2;

        const legs = createLegs(g, ball, red, dark, bone);

        const wings = [];
        const wingMat = mat(0x7a100c, { side: THREE.DoubleSide, emissive: 0x2a0300 });
        for (const s of [-1, 1]) {
            const pivot = new THREE.Group();
            pivot.position.set(s * 1.3, 3.6, 0.4);
            const pts = [[0, 0, 0.8], [3.5, 1.8, 1.4], [8, 1, 0], [6, 0.3, -1.6], [5, 0.5, -1], [3.6, 0, -2.8], [2.4, 0.2, -1.6], [0, 0, -1.8]]
                .map(p => new THREE.Vector3(p[0] * s, p[1], p[2]));
            const v = [];
            for (let i = 1; i < pts.length - 1; i++) for (const p of [pts[0], pts[i], pts[i + 1]]) v.push(p.x, p.y, p.z);
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
            geo.computeVertexNormals();
            add(pivot, geo, wingMat, 0, 0, 0);
            for (const [a, b] of [[0, 1], [1, 2], [1, 3], [1, 5]]) {
                const curve = new THREE.LineCurve3(pts[a], pts[b]);
                add(pivot, new THREE.TubeGeometry(curve, 1, 0.14, 5), dark, 0, 0, 0);
            }
            body.add(pivot);
            wings.push({ pivot, s });
        }
        g.userData = { body, torso, chest, glow, neck, head, jaw, tail, wings, legs };
        return g;
    }

    class DragonManager {
        constructor(game) {
            this.game = game;
            this.scene = game.scene;
            this.world = game.world;
            this.player = game.player;
            this.fx = [];
            this.meteors = [];
            this.t = 0;
            this.breathCd = 3; this.biteCd = 0; this.meteorCd = 4;
            this.breathT = 0; this.biteT = 0; this.lavaCd = 0;
            this.bitten = false; this.impact = false;
            this.biteAim = { x: 0, y: HEAD_REST.y, z: HEAD_REST.z, pitch: 0 };
            this.roarT = 0; this.roarMix = 0; this.shake = 0;
            this.gait = 0; this.walk = 0; this.stride = 0; // fase e intensidade da caminhada
            this.awake = false; this.enraged = false;
            this._fxGeo = new THREE.IcosahedronGeometry(0.45, 0);

            const mesh = createDragonMesh();
            const pos = new THREE.Vector3(CFG.home.x, this.world.getTerrainHeight(CFG.home.x, CFG.home.z), CFG.home.z);
            mesh.position.copy(pos);
            this.scene.add(mesh);
            this.dragon = { type: 'dragon', mesh, pos, hp: CFG.hp, maxHp: CFG.hp, alive: true };
            this.enemies = [this.dragon];

            this.bar = document.createElement('div');
            this.bar.style.cssText = 'position:fixed;left:50%;bottom:120px;transform:translateX(-50%);width:min(420px,70vw);z-index:20;pointer-events:none;display:none;text-align:center;color:#fecaca;font:bold 13px sans-serif;text-shadow:0 1px 3px #000';
            this.bar.innerHTML = '<div></div><div style="height:12px;background:#1c0a0a;border:1px solid #f87171;border-radius:6px;overflow:hidden"><div style="height:100%;width:100%;background:linear-gradient(90deg,#b91c1c,#f97316)"></div></div>';
            document.body.appendChild(this.bar);
        }

        _hurt(amount) {
            // Dano do dragão (mordida, sopro, lava, meteoro) não é bloqueado pelo escudo
            if (this.player.hp <= 0 || !this.player.takeDamage(amount, undefined, true)) return;
            const o = document.getElementById('damage-overlay');
            if (o) { o.style.opacity = '1'; setTimeout(() => o.style.opacity = '0', 200); }
            if (this.player.hp <= 0) this.game.triggerPlayerDeath();
        }

        _puff(from, vel, life, color, size = 1, grow = 2.5) {
            const m = new THREE.Mesh(this._fxGeo, new THREE.MeshBasicMaterial({ color, transparent: true }));
            m.position.copy(from);
            this.scene.add(m);
            m.scale.setScalar(size);
            this.fx.push({ m, vel, life, max: life, size, grow });
        }

        update(dt) {
            this.t += dt;
            const p = this.player.position;

            // Dano de lava
            this.lavaCd -= dt;
            if (this.lavaCd <= 0 && this.world.isInLava(p)) { this.lavaCd = 0.8; this._hurt(CFG.lava); }

            this._updateFx(dt);
            this._updateMeteors(dt);

            const e = this.dragon;
            if (!e.alive) return;
                        const dx = p.x - e.pos.x, dz = p.z - e.pos.z, dist = Math.hypot(dx, dz);

            if (!this.awake && (dist < CFG.aggro || e.hp < e.maxHp)) {
                this.awake = true;
                this.game.showToast('O DRAGÃO DESPERTOU!', 'red');
            }

            let moved = 0, turned = 0;
            if (this.awake) {
                this.bar.style.display = 'block';
                const want = Math.atan2(dx, dz);
                let da = Math.atan2(Math.sin(want - e.mesh.rotation.y), Math.cos(want - e.mesh.rotation.y));
                // Durante o sopro gira devagar: dá para desviar pelos lados
                const turn = (this.breathT > 0 ? 0.7 : 2.4) * dt;
                const step = this.biteT > 0 ? 0 : Math.max(-turn, Math.min(turn, da)); // no bote não gira o corpo
                e.mesh.rotation.y += step;
                turned = Math.abs(step);

                this.breathCd -= dt; this.biteCd -= dt;
                if (this.breathT > 0) {
                    this._breathe(dt, p);
                } else if (this.biteT > 0) {
                    this._bite(dt, p, dist, da);
                } else if (dist < 8 && this.biteCd <= 0 && Math.abs(da) < 1) {
                    this.biteCd = 2; this.biteT = BITE.total; this.bitten = false;
                } else if (this.breathCd <= 0 && dist < 22) {
                    this.breathT = BREATH.total; // 0,9 s de aviso + 1,7 s de fogo
                    this.breathCd = this.enraged ? 5 : 7.5;
                    this.game.showToast('O dragão vai cuspir fogo!', 'amber');
                } else if (dist > 7 && Math.abs(da) < 1.2) { // primeiro vira, depois anda
                    const sp = CFG.speed * (this.enraged ? 1.4 : 1) * dt;
                    const nx = e.pos.x + dx / dist * sp, nz = e.pos.z + dz / dist * sp;
                    if (Math.hypot(nx - CFG.home.x, nz - CFG.home.z) < CFG.leash) { e.pos.x = nx; e.pos.z = nz; moved = sp; }
                }

                if (e.hp < e.maxHp * 0.5) {
                    if (!this.enraged) { this.enraged = true; this.game.showToast('Dragão enfurecido! Meteoros!', 'red'); }
                    this.meteorCd -= dt;
                    if (this.meteorCd <= 0) {
                        this.meteorCd = 4.5;
                        this.roarT = ROAR;
                        this._spawnMeteor(p.x, p.z);
                        for (let i = 0; i < 3; i++) this._spawnMeteor(p.x + Math.random() * 18 - 9, p.z + Math.random() * 18 - 9);
                    }
                }
            }

            // Colisão do corpo
            const min = CFG.body + 0.5;
            if (dist < min && dist > 0.01) {
                p.x = e.pos.x + dx / dist * min; p.z = e.pos.z + dz / dist * min;
                this.player.group.position.copy(p);
            }

            // Animação
            e.pos.y = this.world.getTerrainHeight(e.pos.x, e.pos.z);
            e.mesh.position.copy(e.pos);
            // Caminhada: a fase avança com a distância percorrida, assim o pé não desliza
            const turning = turned > 0.6 * dt;
            const blend = Math.min(1, dt * 8);
            this.walk += ((moved > 0 || turning ? 1 : 0) - this.walk) * blend;
            this.stride += ((moved > 0 ? 1 : turning ? 0.25 : 0) - this.stride) * blend;
            this.gait = (this.gait + Math.max(moved, turned * 2) / (LEG.stride * 2)) % 1;

            const ps = this._currentPose(dt);
            this._applyPose(ps);
            this._attackFx(ps, dt);
        }

        _currentPose(dt) {
            const attacking = this.biteT > 0 || this.breathT > 0;
            const ps = this.biteT > 0 ? bitePose(BITE.total - this.biteT, this.biteAim)
                : this.breathT > 0 ? breathPose(BREATH.total - this.breathT)
                : pose();
            this.roarMix += ((attacking ? 0 : 1) - this.roarMix) * Math.min(1, dt * 10);
            if (this.roarT > 0) {
                addRoar(ps, ROAR - this.roarT, this.roarMix);
                this.roarT -= dt;
            }
            ps.hy += Math.sin(this.t * 2) * 0.12; // respiração
            return ps;
        }

        _applyPose(ps) {
            const { body, torso, chest, glow, neck, head, jaw, tail, wings, legs } = this.dragon.mesh.userData;

            // Tronco: inclina em torno do quadril traseiro
            const pivot = new THREE.Vector3(0, 2.4, -1.5);
            const bob = -Math.cos(this.gait * Math.PI * 4) * 0.12 * this.walk;
            body.rotation.x = ps.pitch;
            body.position.copy(pivot).sub(pivot.clone().applyEuler(body.rotation));
            body.position.y += ps.by + bob;
            body.position.z += ps.bz;
            body.updateMatrix();

            const c = ps.chest;
            torso.scale.set(1.7 * (1 + 0.07 * c), 1.5 * (1 + 0.09 * c), 2.8);
            chest.scale.set(1.35 * (1 + 0.18 * c), 1.15 * (1 + 0.22 * c), 2.4);
            chest.material.emissiveIntensity = c * 0.8;

            legs.forEach(leg => this._animateLeg(leg, body, ps));

            // A pose dá a cabeça em relação ao chão; converte para o espaço do tronco
            head.position.set(ps.hx, ps.hy, ps.hz).applyMatrix4(body.matrix.clone().invert());
            head.rotation.set(ps.hp - ps.pitch, ps.hyaw, ps.hroll);
            jaw.rotation.x = Math.max(0, ps.jaw);
            glow.visible = ps.glow > 0.03;
            glow.scale.setScalar(ps.glow * (0.8 + Math.sin(this.t * 30) * 0.1));
            updateNeck(neck, head);

            const flap = this.awake ? 4 : 1.2;
            const amp = (this.awake ? 0.45 : 0.1) * (1 - 0.75 * Math.min(1, Math.abs(ps.lift)));
            wings.forEach(w => {
                w.pivot.rotation.z = w.s * (0.15 + Math.sin(this.t * flap) * amp + ps.lift * 0.7);
                w.pivot.rotation.y = w.s * ps.sweep * 1.2;
            });
            tail.forEach((s, i) => {
                const k = i / (tail.length - 1);
                s.position.x = Math.sin(this.t * 2.5 - i * 0.25) * i * 0.07;
                s.position.y = 2.4 - i * 0.1 + ps.tail * k * k * 2;
            });
        }

        /** Efeitos presos à animação (usam a posição real da boca e da pata) */
        _attackFx(ps, dt) {
            const e = this.dragon, { head, legs } = e.mesh.userData;
            e.mesh.updateMatrixWorld(true);
            const mouth = head.localToWorld(new THREE.Vector3(0, -0.45, 2.0));

            if (this.impact) { // momento em que a mordida e a pata acertam
                this.impact = false;
                const paw = legs.find(l => l.z > 0 && Math.sign(l.x) === this._pawSide()).foot.getWorldPosition(new THREE.Vector3());
                this.game.spawnParticles(mouth, 0xffe2b0, 12);
                this.game.spawnParticles(paw, 0x8a6a55, 16);
                this.game.particles?.spawnRing?.(paw, 0xff9a50, 0.4);
                if (e.pos.distanceTo(this.player.position) < 14) this.shake = 0.35;
            }
            if (this.shake > 0 && this.game.camera) {
                this.game.camera.position.x += (Math.random() - 0.5) * this.shake;
                this.game.camera.position.y += (Math.random() - 0.5) * this.shake;
            }
            this.shake = Math.max(0, this.shake - dt * 1.4);

            if (this.breathT <= 0) return;
            const t = BREATH.total - this.breathT;
            if (t < BREATH.fire) { // faíscas sendo sugadas para a boca
                const off = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).setLength(2.2);
                this._puff(mouth.clone().add(off), off.multiplyScalar(-4), 0.25, 0xffd060, 0.45, 0);
                return;
            }
            if (t > BREATH.relax + 0.1) return;
            const a = e.mesh.rotation.y + ps.hyaw;
            const drop = -(mouth.y - e.pos.y - 1.5) / 0.75;
            for (let i = 0; i < 3; i++) {
                const dir = a + (Math.random() - 0.5) * 0.44, speed = 20 + Math.random() * 6;
                this._puff(mouth, new THREE.Vector3(Math.sin(dir) * speed, drop + (Math.random() - 0.5) * 2.5, Math.cos(dir) * speed),
                    0.8, Math.random() < 0.5 ? 0xff4a00 : 0xffb000);
            }
            this._puff(mouth, new THREE.Vector3(Math.sin(a) * 12, drop / 2, Math.cos(a) * 12), 0.2, 0xfff3b0, 0.8, 1.5);
        }

        /** Lado da pata que golpeia: o mesmo lado do alvo */
        _pawSide() { return this.biteAim.x >= 0 ? 1 : -1; }

        /** Posiciona um pé (apoio: vai para trás; balanço: levanta e avança) e dobra quadril e joelho */
        _animateLeg(leg, body, ps) {
            const e = this.dragon, a = e.mesh.rotation.y;
            const u = (this.gait + leg.offset) % 1;
            let along, lift = 0;
            if (u < 0.5) {
                along = 0.5 - u * 2;
            } else {
                const k = (u - 0.5) * 2;
                along = -0.5 + (0.5 - 0.5 * Math.cos(k * Math.PI));
                lift = Math.sin(k * Math.PI) * LEG.lift;
            }
            const paw = leg.z > 0 && Math.sign(leg.x) === this._pawSide();
            const footZ = leg.z + along * LEG.stride * this.stride + (paw ? ps.pawZ : 0);
            // Altura do chão sob o pé (terreno irregular e bordas da lava)
            const wx = e.pos.x + leg.x * Math.cos(a) + footZ * Math.sin(a);
            const wz = e.pos.z - leg.x * Math.sin(a) + footZ * Math.cos(a);
            const ground = this.world.getTerrainHeight(wx, wz) - e.pos.y;
            const footY = ground + LEG.ankle + lift * this.walk + (paw ? ps.pawY : 0);
            // O quadril acompanha o tronco; o pé continua plantado no chão
            const hip = new THREE.Vector3(leg.x, LEG.hip, leg.z).applyMatrix4(body.matrix);
            const tz = footZ - hip.z, ty = footY - hip.y;

            const L1 = LEG.thigh, L2 = LEG.shin;
            const d = Math.max(0.5, Math.min(L1 + L2 - 0.001, Math.hypot(tz, ty)));
            const hipA = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
            const kneeA = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2))));
            leg.hip.position.copy(hip);
            leg.hip.rotation.x = Math.atan2(-tz, -ty) + leg.bend * hipA;
            leg.knee.rotation.x = -leg.bend * (Math.PI - kneeA);
            leg.foot.rotation.x = -(leg.hip.rotation.x + leg.knee.rotation.x); // sola sempre reta
        }

        _bite(dt, p, dist, da) {
            const e = this.dragon, a = e.mesh.rotation.y;
            const before = BITE.total - this.biteT;
            this.biteT = Math.max(0, this.biteT - dt);
            const t = BITE.total - this.biteT;
            if (before < BITE.strike) { // mira no jogador até o bote começar
                const dx = p.x - e.pos.x, dz = p.z - e.pos.z;
                const lx = dx * Math.cos(a) - dz * Math.sin(a), lz = dx * Math.sin(a) + dz * Math.cos(a);
                const near = Math.max(0, 4.4 - (lz - 1.7)); // alvo colado: morde de cima para baixo
                this.biteAim.x = clamp(lx, -2.5, 2.5);
                this.biteAim.y = clamp(p.y - e.pos.y + 1.8, 1.6, 5) + near * 0.6;
                this.biteAim.z = clamp(lz - 1.7, 4.4, 6.8);
                this.biteAim.pitch = 0.3 + near * 0.35;
            }
            if (before < BITE.strike && t >= BITE.strike && typeof Sound !== 'undefined') Sound.playWhoosh?.();
            // O dano só acontece quando a cabeça chega: dá para escapar no recuo
            if (!this.bitten && t >= BITE.hit) {
                this.bitten = true; this.impact = true;
                if (dist < 8 && Math.abs(da) < 1) this._hurt(CFG.bite);
            }
        }

        _breathe(dt, p) {
            this.breathT -= dt;
            if (BREATH.total - this.breathT < BREATH.fire) return; // ainda enchendo o peito
            const e = this.dragon, a = e.mesh.rotation.y;
            const dx = p.x - e.pos.x, dz = p.z - e.pos.z, dist = Math.hypot(dx, dz);
            const diff = Math.atan2(Math.sin(Math.atan2(dx, dz) - a), Math.cos(Math.atan2(dx, dz) - a));
            if (dist < 21 && Math.abs(diff) < 0.4) this._hurt(CFG.breath);
        }

        _spawnMeteor(x, z) {
            const y = this.world.getTerrainHeight(x, z);
            const ring = new THREE.Mesh(new THREE.RingGeometry(2.2, 3, 24),
                new THREE.MeshBasicMaterial({ color: 0xffdd00, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
            ring.rotation.x = -Math.PI / 2;
            ring.position.set(x, y + 0.2, z);
            const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.3, 0), new THREE.MeshBasicMaterial({ color: 0xff6a00 }));
            rock.position.set(x, y + 36, z);
            this.scene.add(ring, rock);
            this.meteors.push({ ring, rock, x, y, z, t: 1.4 });
        }

        _remove(o) {
            this.scene.remove(o);
            o.geometry.dispose();
            o.material.dispose();
        }

        _updateMeteors(dt) {
            for (let i = this.meteors.length - 1; i >= 0; i--) {
                const m = this.meteors[i];
                m.t -= dt;
                m.rock.position.y = m.y + Math.max(0, m.t / 1.4) * 36;
                if (m.t > 0) continue;
                if (Math.hypot(this.player.position.x - m.x, this.player.position.z - m.z) < 3) this._hurt(CFG.meteor);
                this.game.spawnParticles(new THREE.Vector3(m.x, m.y + 1, m.z), 0xff5a00, 14);
                this._remove(m.ring); this._remove(m.rock);
                this.meteors.splice(i, 1);
            }
        }

        _updateFx(dt) {
            for (let i = this.fx.length - 1; i >= 0; i--) {
                const f = this.fx[i];
                f.life -= dt;
                if (f.life <= 0) {
                    this.scene.remove(f.m);
                    f.m.material.dispose();
                    this.fx.splice(i, 1);
                    continue;
                }
                f.m.position.addScaledVector(f.vel, dt);
                f.m.scale.setScalar(f.size * (1 + (1 - f.life / f.max) * f.grow));
                f.m.material.opacity = f.life / f.max;
            }
            const e = this.dragon;
            this.bar.firstChild.textContent = 'DRAGÃO VERMELHO — ' + Math.max(0, Math.ceil(e.hp)) + ' / ' + e.maxHp;
            this.bar.lastChild.firstChild.style.width = Math.max(0, e.hp / e.maxHp * 100) + '%';
        }

        checkPlayerAttack(playerPos, playerRot, range) {
            const e = this.dragon;
            if (!e.alive) return { hit: false, kills: [] };
            const dx = e.pos.x - playerPos.x, dz = e.pos.z - playerPos.z, dist = Math.hypot(dx, dz) || 1;
            const facing = (Math.sin(playerRot) * dx + Math.cos(playerRot) * dz) / dist;
            if (dist - CFG.body >= range || facing < 0.25) return { hit: false, kills: [] };
            const dmg = this.player.getAttackDamage ? this.player.getAttackDamage() : 25;
            e.hp -= dmg;
            const at = e.pos.clone(); at.y += 4;
            this.game.showPopDamage(at, dmg);
            this.game.spawnParticles(at, 0xff3b1f, 8);
            if (typeof Sound !== 'undefined') Sound.playHit?.();
            const kills = [];
            if (e.hp <= 0) kills.push({ enemy: e, rewards: this._killEnemy(e) });
            return { hit: true, kills };
        }

        _killEnemy(e) {
            if (!e.alive) return null;
            e.alive = false;
            e.hp = 0;
            this.breathT = 0; this.biteT = 0; this.roarT = 0; this.impact = false;
            this.scene.remove(e.mesh);
            for (let i = 0; i < 6; i++) {
                const at = e.pos.clone(); at.y += 1 + i;
                this.game.spawnParticles(at, i % 2 ? 0xffb000 : 0xff3b1f, 16);
            }
            this.player.gainXP(CFG.xp, () => this.game.syncHUD());
            this.player.gold = (this.player.gold || 0) + CFG.gold;
            this.game.showToast(`Dragão derrotado! +${CFG.xp} XP · +${CFG.gold} ouro`, 'amber');
            this.bar.remove();
            this.game.saveProgress(false);
            return { xp: CFG.xp, gold: CFG.gold, type: 'dragon' };
        }

        dispose() {
            const m = this.dragon.mesh;
            this.scene.remove(m);
            m.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
            this.fx.forEach(f => { this.scene.remove(f.m); f.m.material.dispose(); });
            this.meteors.forEach(x => { this._remove(x.ring); this._remove(x.rock); });
            this._fxGeo.dispose();
            this.fx = []; this.meteors = []; this.enemies = [];
            this.bar.remove();
        }
    }

    global.DragonManager = DragonManager;
})(window);
