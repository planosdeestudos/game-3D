/**
 * reino_demoniaco.js — Reino Demoníaco (mapId 7)
 *
 * Mundo de pedra vulcânica sob céu vermelho, com poças de lava, pilares de basalto
 * e o trono do Rei Demônio no centro. Entrada: portal na sala do chefe do Labirinto.
 * Saída: portal perto da entrada, que volta à Vale Selvagem.
 *
 * Depende de: THREE, EnemyManager (inimigos.js), MonstroCavernaManager (monstro_caverna.js),
 *             Labirinto / LABIRINTO_ENTRANCE (labirinto.js).
 */
(function (global) {
    'use strict';

    const ARENA_R = 60;                       // raio da arena (parede de basalto ao redor)
    const SPAWN = { x: 0, z: 56 };            // chegada do portal (sul)
    const THRONE = { x: 0, z: -6 };           // trono (fundo da arena)
    const KING_HOME = { x: 0, z: 2 };         // o Rei fica entre o trono e a chegada

    global.REINO_DEMONIACO_SPAWN = SPAWN;

    let _seed = 777;
    const rnd = () => { _seed = (_seed * 16807) % 2147483647; return _seed / 2147483647; };

    function makeTex(size, draw, repeat) {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        draw(c.getContext('2d'), size);
        const t = new THREE.CanvasTexture(c);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        if (repeat) t.repeat.set(repeat[0], repeat[1]);
        t.anisotropy = 4;
        return t;
    }

    /** Basalto vulcânico: placas escuras com rachaduras avermelhadas. */
    function drawBasalt(g, s) {
        g.fillStyle = '#211010';
        g.fillRect(0, 0, s, s);
        for (let i = 0; i < 900; i++) {
            g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '70,20,14'},${0.15 + rnd() * 0.25})`;
            g.beginPath();
            g.arc(rnd() * s, rnd() * s, 0.6 + rnd() * 2.2, 0, Math.PI * 2);
            g.fill();
        }
        for (let i = 0; i < 22; i++) {
            let x = rnd() * s, y = rnd() * s;
            g.strokeStyle = rnd() < 0.6 ? 'rgba(160,30,10,0.45)' : 'rgba(0,0,0,0.7)';
            g.lineWidth = 0.8 + rnd();
            g.beginPath();
            g.moveTo(x, y);
            for (let k = 0; k < 6; k++) {
                x += (rnd() - 0.5) * 36;
                y += (rnd() - 0.5) * 36;
                g.lineTo(x, y);
            }
            g.stroke();
        }
    }

    /** Pedra de trono e pilares: basalto mais claro e riscado. */
    function drawObsidian(g, s) {
        g.fillStyle = '#120a0c';
        g.fillRect(0, 0, s, s);
        for (let i = 0; i < 120; i++) {
            g.strokeStyle = `rgba(${rnd() < 0.5 ? '200,160,160' : '0,0,0'},${0.05 + rnd() * 0.1})`;
            g.lineWidth = 0.6 + rnd();
            const x = rnd() * s;
            g.beginPath();
            g.moveTo(x, 0);
            g.lineTo(x + (rnd() - 0.5) * 12, s);
            g.stroke();
        }
    }

    /** Baú de madeira escura (mesmo contrato do labirinto: children[0] é o corpo, userData.lidPivot). */
    function makeChest(scene) {
        const group = new THREE.Group();
        const wood = new THREE.MeshStandardMaterial({ color: 0x4a2a1c, roughness: 0.9 });
        const iron = new THREE.MeshStandardMaterial({ color: 0x3a3a40, roughness: 0.5, metalness: 0.7 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 0.75), wood);
        body.position.set(0, 0.35, 0);
        body.castShadow = true;
        group.add(body);
        for (const x of [-0.42, 0.42]) {
            const band = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 0.78), iron);
            band.position.set(x, 0.35, 0);
            group.add(band);
        }
        const lidPivot = new THREE.Group();
        lidPivot.position.set(0, 0.7, -0.375);
        group.add(lidPivot);
        const lid = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.25, 0.75), wood);
        lid.position.set(0, 0.125, 0.375);
        lid.castShadow = true;
        lidPivot.add(lid);
        group.userData = { opened: false, lidPivot };
        scene.add(group);
        return group;
    }

    /** Anel de fogo (portal) em pé, com brilho pulsante — usado na saída. */
    function makePortalVisual(scene, x, z, color) {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        const stone = new THREE.MeshStandardMaterial({ color: 0x1a0c0c, roughness: 0.9 });
        for (const sx of [-1.7, 1.7]) {
            const p = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 4.6, 10), stone);
            p.position.set(sx, 2.3, 0);
            p.castShadow = true;
            g.add(p);
        }
        const top = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.7, 0.8), stone);
        top.position.set(0, 4.75, 0);
        g.add(top);
        const swirl = new THREE.Mesh(
            new THREE.CircleGeometry(1.5, 32),
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
        );
        swirl.position.set(0, 2.3, 0);
        g.add(swirl);
        scene.add(g);
        return { group: g, swirl };
    }

    // ---------------- Ruído e texturas realistas (tileáveis) ----------------
    function hash2(x, y) {
        let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    }
    function hash3(x, y, z) {
        return hash2(Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663), (z | 0) * 83492791 + 1013904223);
    }
    function vnoise(x, y, P) {
        const xi = Math.floor(x), yi = Math.floor(y);
        const xf = x - xi, yf = y - yi;
        const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
        const x0 = ((xi % P) + P) % P, y0 = ((yi % P) + P) % P;
        const x1 = (x0 + 1) % P, y1 = (y0 + 1) % P;
        const a = hash2(x0, y0), b = hash2(x1, y0), c = hash2(x0, y1), d = hash2(x1, y1);
        return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }
    function fbm(x, y, P, oct) {
        let s = 0, amp = 0.5, f = 1, norm = 0;
        for (let i = 0; i < oct; i++) {
            s += vnoise(x * f, y * f, P * f) * amp;
            norm += amp; amp *= 0.5; f *= 2;
        }
        return s / norm;
    }
    const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

    /** Gera textura por pixel a partir de fn(u,v) -> [r,g,b] (0..255). */
    function makeImgTex(size, fn, repeat) {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const g = c.getContext('2d');
        const img = g.createImageData(size, size);
        const d = img.data;
        for (let j = 0; j < size; j++) {
            for (let i = 0; i < size; i++) {
                const col = fn(i / size, j / size);
                const k = (j * size + i) * 4;
                d[k] = col[0]; d[k + 1] = col[1]; d[k + 2] = col[2]; d[k + 3] = 255;
            }
        }
        g.putImageData(img, 0, 0);
        const t = new THREE.CanvasTexture(c);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        if (repeat) t.repeat.set(repeat[0], repeat[1]);
        t.anisotropy = 4;
        return t;
    }

    /** Basalto com rachaduras incandescentes (chão e muralhas). */
    const basaltFn = (u, v) => {
        const base = 0.07 + fbm(u * 8, v * 8, 8, 5) * 0.2 + fbm(u * 40, v * 40, 40, 3) * 0.07;
        const crack = Math.abs(fbm(u * 6 + 3.1, v * 6 + 1.7, 6, 5) - 0.5);
        const vein = clamp01(1 - crack / 0.012);
        const glow = vein * (0.45 + 0.4 * fbm(u * 24, v * 24, 24, 2));
        return [255 * clamp01(base * 0.95 + glow * 0.8), 255 * clamp01(base * 0.7 + glow * 0.22), 255 * clamp01(base * 0.6)];
    };

    /** Pedra de castelo: blocos irregulares com argamassa escura. */
    const stoneFn = (u, v) => {
        const bu = u * 6, bv = v * 8;
        const row = Math.floor(bv), off = (row % 2) * 0.5;
        const col = Math.floor(bu + off);
        const fu = (bu + off) - col, fv = bv - row;
        const mortar = (fu < 0.05 || fv < 0.07) ? 0.35 : 1;
        const n = fbm(u * 20, v * 20, 20, 4);
        const l = (0.2 + n * 0.3 + hash2(col, row) * 0.12) * mortar;
        return [255 * l * 1.0, 255 * l * 0.92, 255 * l * 0.9];
    };

    /** Janelas acesas (mapa de emissão). */
    const windowFn = (u, v) => {
        const cu = Math.floor(u * 6), cv = Math.floor(v * 12);
        const fu = (u * 6) % 1, fv = (v * 12) % 1;
        const lit = hash2(cu + 3, cv + 7) > 0.5 && fu > 0.25 && fu < 0.75 && fv > 0.3 && fv < 0.7;
        return lit ? [255, 110, 30] : [0, 0, 0];
    };

    /** Lava: veios brilhantes sobre crosta escura (animada por offset). */
    const lavaFn = (u, v) => {
        const n = fbm(u * 6, v * 6, 6, 5);
        const crack = Math.abs(n - 0.5);
        const hot = clamp01(1 - crack / 0.09);
        const r = 120 + 135 * hot, g = 20 + 150 * hot * hot, b = 10 + 40 * hot * hot * hot;
        return [r, g, b];
    };

    /** Céu: vermelho-escuro no alto, brasa no horizonte. */
    const skyFn = (u, v) => {
        const t = v;
        const top = [6, 2, 10], mid = [60, 12, 14], hor = [255, 90, 30];
        let c;
        if (t < 0.5) {
            const k = t / 0.5;
            c = [top[0] + (mid[0] - top[0]) * k, top[1] + (mid[1] - top[1]) * k, top[2] + (mid[2] - top[2]) * k];
        } else {
            const k = clamp01((t - 0.5) / 0.2);
            c = [mid[0] + (hor[0] - mid[0]) * k, mid[1] + (hor[1] - mid[1]) * k, mid[2] + (hor[2] - mid[2]) * k];
        }
        const cl = fbm(u * 10, t * 6, 10, 4);
        const streak = clamp01((cl - 0.5) * 2) * 0.35;
        return [c[0] + 60 * streak, c[1] + 10 * streak, c[2] + 6 * streak];
    };

    /** Montanha/rocha irregular: icosaedro com deslocamento determinístico por posição. */
    function makeRockyGeo(detail) {
        const g = new THREE.IcosahedronGeometry(1, detail);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
            const key = [Math.round(x * 1000), Math.round(y * 1000), Math.round(z * 1000)];
            const n1 = hash3(key[0], key[1], key[2]);
            const n2 = vnoise(x * 2.2 + 5, z * 2.2 + y * 2.2, 8);
            const ridge = Math.abs(n2 - 0.5) * 0.6;
            const d = 0.8 + n1 * 0.3 + ridge;
            let ny = y * d;
            if (ny < 0) ny *= 0.15;          // base achatada
            p.setXYZ(i, x * d, ny, z * d);
        }
        g.computeVertexNormals();
        return g;
    }

    /** Wyvern demoníaco: corpo, cabeça com chifres, cauda e asas que batem. */
    function makeWyvern(skinMat, eyeMat, membraneMat) {
        const g = new THREE.Group();
        const body = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), skinMat);
        body.scale.set(0.9, 0.8, 2.2);
        body.castShadow = true;
        g.add(body);
        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 1.8, 8), skinMat);
        neck.position.set(0, 0.6, 2.4); neck.rotation.x = -0.8;
        g.add(neck);
        const head = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.6, 8), skinMat);
        head.rotation.x = Math.PI / 2; head.position.set(0, 1.1, 3.6);
        g.add(head);
        for (const sx of [-0.25, 0.25]) {
            const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), eyeMat);
            eye.position.set(sx, 1.25, 3.4);
            g.add(eye);
            const horn = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.7, 6), skinMat);
            horn.position.set(sx * 1.2, 1.5, 2.9); horn.rotation.z = sx * -0.6;
            g.add(horn);
        }
        for (let i = 0; i < 4; i++) {
            const r = 0.45 - i * 0.09;
            const seg = new THREE.Mesh(new THREE.ConeGeometry(r, 1.1, 8), skinMat);
            seg.rotation.x = -Math.PI / 2;
            seg.position.set(0, -0.1 - i * 0.12, -2.4 - i * 0.95);
            g.add(seg);
        }
        const wingShape = new THREE.Shape();
        wingShape.moveTo(0, 0.4); wingShape.lineTo(4.6, 1.1); wingShape.lineTo(4.0, -0.4);
        wingShape.lineTo(2.4, -0.2); wingShape.lineTo(1.6, -1.3); wingShape.lineTo(0, -0.3);
        wingShape.closePath();
        const wingGeo = new THREE.ShapeGeometry(wingShape);
        const wings = [];
        for (const side of [-1, 1]) {
            const pivot = new THREE.Group();
            pivot.position.set(side * 0.7, 0.5, 0.4);
            if (side < 0) pivot.scale.x = -1;
            const w = new THREE.Mesh(wingGeo, membraneMat);
            w.material.side = THREE.DoubleSide;
            pivot.add(w);
            g.add(pivot);
            wings.push(pivot);
        }
        return { group: g, wings };
    }

    /** Torre demoníaca: corpo de pedra com janelas acesas e coroa de espinhos. */
    function makeDemonTower(stoneMat, windowMat, roofMat, w, d, h) {
        const g = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stoneMat);
        body.position.y = h / 2;
        body.castShadow = true;
        body.receiveShadow = true;
        g.add(body);
        const lit = new THREE.Mesh(new THREE.BoxGeometry(w * 1.001, h * 0.98, d * 1.001), windowMat);
        lit.position.y = h / 2;
        g.add(lit);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.7, h * 0.35, 4), roofMat);
        roof.rotation.y = Math.PI / 4;
        roof.position.y = h + h * 0.17;
        roof.castShadow = true;
        g.add(roof);
        for (let i = 0; i < 4; i++) {
            const sx = (i % 2 === 0 ? -1 : 1) * w * 0.4, sz = (i < 2 ? -1 : 1) * d * 0.4;
            const sp = new THREE.Mesh(new THREE.ConeGeometry(0.18, 2.2, 6), roofMat);
            sp.position.set(sx, h + 1.1, sz);
            g.add(sp);
        }
        return g;
    }

    /** Árvore morta e carbonizada. */
    function makeDeadTree(mat) {
        const g = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.6, 7, 7), mat);
        trunk.position.y = 3.5; trunk.castShadow = true;
        g.add(trunk);
        for (let i = 0; i < 5; i++) {
            const a = rnd() * Math.PI * 2;
            const b = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.18, 3 + rnd() * 2, 5), mat);
            b.position.set(Math.cos(a) * 0.8, 4.5 + rnd() * 2.5, Math.sin(a) * 0.8);
            b.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
            g.add(b);
        }
        return g;
    }

    /** Pilar de caveira: haste de ossos com crânio e olhos em brasa. */
    function makeSkullSpike(boneMat, eyeMat) {
        const g = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 5, 8), boneMat);
        pole.position.y = 2.5; pole.castShadow = true;
        g.add(pole);
        const skull = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 10), boneMat);
        skull.scale.set(1, 1.1, 1.1); skull.position.y = 5.4;
        g.add(skull);
        for (const sx of [-0.22, 0.22]) {
            const e = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), eyeMat);
            e.position.set(sx, 5.5, 0.5);
            g.add(e);
        }
        return g;
    }

    class WorldReinoDemoniaco {
        constructor(scene) {
            this.scene = scene;
            this.colliders = [];
            this.chests = [];
            this.collectibles = [];
            this.cfg = { waterLevel: -10, gateAngle: 0, gateHalfAngle: 0, gateWidth: 0 };
            this._groups = [];
            this._meshes = [];
            this._dungeonPts = [];
            this.monsterSpawns = [];
            this.spawnPoint = { x: SPAWN.x, z: SPAWN.z };
            this.throneSpot = { x: THRONE.x, z: THRONE.z };
        }

        /** Chão plano na altura 0. */
        getTerrainHeight() { return 0; }

        /** Empurra um corpo para fora de pilares, trono e da parede da arena. */
        resolveRadius(x, z, bodyR = 0.6) {
            for (let pass = 0; pass < 2; pass++) {
                for (const c of this.colliders) {
                    if (c.halfW !== undefined) {
                        const ex = c.halfW + bodyR, ez = c.halfD + bodyR;
                        const dx = x - c.x, dz = z - c.z;
                        if (Math.abs(dx) < ex && Math.abs(dz) < ez) {
                            const px = ex - Math.abs(dx), pz = ez - Math.abs(dz);
                            if (px < pz) x = c.x + (dx >= 0 ? ex : -ex);
                            else z = c.z + (dz >= 0 ? ez : -ez);
                        }
                    } else if (c.radius !== undefined) {
                        const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), min = c.radius + bodyR;
                        if (d < min && d > 0.001) { x += dx / d * (min - d); z += dz / d * (min - d); }
                    }
                }
            }
            return { x, z };
        }

        /** Atualização visual por frame (lava, chamas, voo dos monstros). */
        update(t = 0) {
            if (this._lavaTex) this._lavaTex.offset.set(t * 0.02, t * 0.035);
            if (this._runeMat) this._runeMat.opacity = 0.6 + 0.3 * Math.sin(t * 1.3);
            if (this._skyMat) {
                const f = (t % 9) < 0.12 ? 1.8 : ((t % 9) < 0.3 ? 1.3 : 1);
                this._skyMat.color.setRGB(f, f * 0.95, f * 0.95);
            }
            if (this._embPts) {
                const arr = this._embPts.geometry.attributes.position.array;
                for (let i = 0; i < this._embBase.length; i += 3) {
                    const rise = ((this._embBase[i + 1] + t * (1.2 + (i % 7) * 0.15)) % 24);
                    arr[i] = this._embBase[i] + Math.sin(t * 0.7 + i) * 0.8;
                    arr[i + 1] = rise;
                    arr[i + 2] = this._embBase[i + 2] + Math.cos(t * 0.6 + i) * 0.8;
                }
                this._embPts.geometry.attributes.position.needsUpdate = true;
            }
            if (this._smoke) {
                for (const sm of this._smoke) {
                    const k = (t * 0.06 + sm.phase) % 1;
                    sm.sp.position.set(sm.x + Math.sin(k * 6) * 3, 150 + k * 60, sm.z);
                    sm.sp.scale.setScalar(10 + k * 30);
                    sm.sp.material.opacity = 0.5 * (1 - k);
                }
            }
            if (this._flames) {
                for (let i = 0; i < this._flames.length; i++) {
                    const f = this._flames[i];
                    const k = 1 + 0.18 * Math.sin(t * 9 + f.phase) + 0.1 * Math.sin(t * 17 + f.phase * 2);
                    f.sprite.scale.set(3.2 * k, 4.2 * k, 1);
                }
            }
            if (this._flyers) {
                for (const f of this._flyers) {
                    const a = f.a0 + f.sign * f.w * t;
                    const x = Math.cos(a) * f.R, z = Math.sin(a) * f.R;
                    const y = f.h + Math.sin(t * 0.8 + f.phase) * 1.6;
                    f.group.position.set(x, y, z);
                    // Aponta o corpo na direção do voo (tangente à órbita)
                    const dx = -Math.sin(a) * f.sign, dz = Math.cos(a) * f.sign;
                    f.group.rotation.y = Math.atan2(dx, dz);
                    f.group.rotation.z = Math.sin(t * 0.8 + f.phase) * 0.06;
                    const flap = 0.25 + 0.6 * (0.5 + 0.5 * Math.sin(t * 6 + f.phase));
                    f.wings[0].rotation.z = -flap;
                    f.wings[1].rotation.z = flap;
                }
            }
        }

        /** Segunda camada de detalhes: rios de lava com pontes, estátuas, obeliscos, runas, brasas, raios e enxame. */
        _buildDetails2() {
            const S = this.scene;
            const addG = (o) => { S.add(o); this._groups.push(o); return o; };

            const stoneTex = makeImgTex(256, stoneFn, [2, 2]);
            const basaltTex = makeImgTex(256, basaltFn, [2, 2]);
            const windowTex = makeImgTex(256, windowFn, [1, 1]);
            const darkStone = new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x9a8a88, roughness: 0.92 });
            const basaltMat = new THREE.MeshStandardMaterial({ map: basaltTex, color: 0xa08078, roughness: 0.95, flatShading: true });
            const litStone = new THREE.MeshStandardMaterial({ map: stoneTex, emissiveMap: windowTex, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.9 });
            const bone = new THREE.MeshStandardMaterial({ color: 0xcfc2a6, roughness: 0.8 });
            const iron = new THREE.MeshStandardMaterial({ color: 0x2c2c32, roughness: 0.5, metalness: 0.7 });
            const lavaMat = new THREE.MeshBasicMaterial({ map: this._lavaTex });
            const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffa040 });
            const runeMat = (() => {
                const c = document.createElement('canvas'); c.width = c.height = 256;
                const g = c.getContext('2d');
                g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
                g.strokeStyle = '#ff7a2a'; g.lineWidth = 6; g.lineCap = 'round';
                for (let i = 0; i < 36; i++) {
                    const a = (i / 36) * Math.PI * 2;
                    const r = 96 + (i % 3) * 8;
                    g.beginPath();
                    g.moveTo(128 + Math.cos(a) * 80, 128 + Math.sin(a) * 80);
                    g.lineTo(128 + Math.cos(a + 0.12) * r, 128 + Math.sin(a + 0.12) * r);
                    g.lineTo(128 + Math.cos(a + 0.25) * 80, 128 + Math.sin(a + 0.25) * 80);
                    g.stroke();
                }
                g.strokeStyle = '#ff5a1a'; g.lineWidth = 3;
                g.beginPath(); g.arc(128, 128, 118, 0, Math.PI * 2); g.stroke();
                g.beginPath(); g.arc(128, 128, 70, 0, Math.PI * 2); g.stroke();
                const t = new THREE.CanvasTexture(c);
                return new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
            })();
            this._runeMat = runeMat;

            // Rios de lava serpenteando pela arena (decorativos) com pontes de pedra
            const riverArcs = [
                { r: 32, a0: -2.9, a1: -1.9 },
                { r: 32, a0: -1.0, a1: 0.9 },
                { r: 44, a0: 2.5, a1: 3.4 }
            ];
            for (const arc of riverArcs) {
                const pts = [];
                for (let i = 0; i <= 14; i++) {
                    const a = arc.a0 + (arc.a1 - arc.a0) * (i / 14);
                    const r = arc.r + Math.sin(i * 1.3) * 1.8;
                    pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
                }
                const curve = new THREE.CatmullRomCurve3(pts);
                const river = new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 1.7, 8, false), lavaMat);
                river.scale.set(1, 0.12, 1);
                river.position.y = 0.05;
                addG(river);
                // Margem de basalto escuro ao redor
                const rim = new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 2.3, 6, false), basaltMat);
                rim.scale.set(1, 0.07, 1);
                rim.position.y = 0.02;
                addG(rim);
            }
            // Pontes de pedra cruzando os rios (para o jogador atravessar)
            for (const [ang, r] of [[0.0, 32], [-2.4, 32]]) {
                const br = new THREE.Group();
                const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.5, 9), darkStone);
                deck.position.y = 0.45; deck.castShadow = true; deck.receiveShadow = true;
                br.add(deck);
                for (const sx of [-1.5, 1.5]) {
                    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.2, 9), darkStone);
                    rail.position.set(sx, 1.0, 0);
                    br.add(rail);
                    for (const sz of [-4.2, 4.2]) {
                        const post = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.8, 6), darkStone);
                        post.position.set(sx, 2.1, sz);
                        br.add(post);
                    }
                }
                br.position.set(Math.cos(ang) * r, 0, Math.sin(ang) * r);
                // Eixo longo da ponte radial (cruza o rio)
                br.rotation.y = Math.atan2(Math.cos(ang), Math.sin(ang));
                addG(br);
            }

            // Estátuas de demônios guardando o caminho até o trono
            const statue = (x, z) => {
                const g = new THREE.Group();
                const ped = new THREE.Mesh(new THREE.BoxGeometry(3, 2.2, 3), darkStone);
                ped.position.y = 1.1; ped.castShadow = true; g.add(ped);
                const torso = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.3, 4.2, 10), basaltMat);
                torso.position.y = 4.3; torso.castShadow = true; g.add(torso);
                const pauld = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), basaltMat);
                pauld.position.set(0, 6.2, 0); pauld.scale.set(1.9, 0.6, 1); g.add(pauld);
                const head = new THREE.Mesh(new THREE.SphereGeometry(0.75, 10, 8), basaltMat);
                head.position.set(0, 7.2, 0); g.add(head);
                for (const sx of [-1, 1]) {
                    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.8, 6), bone);
                    horn.position.set(sx * 0.55, 8.4, -0.1); horn.rotation.z = sx * -0.5; g.add(horn);
                    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 5), eyeMat);
                    eye.position.set(sx * 0.28, 7.3, 0.68); g.add(eye);
                    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 3.2, 8), basaltMat);
                    arm.position.set(sx * 1.3, 4.6, 0.2); arm.rotation.z = sx * 0.25; g.add(arm);
                }
                const sword = new THREE.Mesh(new THREE.BoxGeometry(0.25, 4.5, 0.08), iron);
                sword.position.set(1.8, 3.4, 0.5); sword.rotation.z = -0.35; g.add(sword);
                g.position.set(x, 0, z);
                addG(g);
                this.colliders.push({ x, z, radius: 1.6, type: 'realm_statue' });
            };
            statue(-9, 34); statue(9, 34); statue(-10, 20); statue(10, 20);

            // Obeliscos com runas acesas em volta da arena
            for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2 + 0.5;
                const x = Math.cos(a) * 50, z = Math.sin(a) * 50;
                if (Math.abs(x) < 9 && z > 8) continue;
                const ob = new THREE.Group();
                const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.0, 18, 4), litStone);
                shaft.position.y = 9; shaft.castShadow = true; ob.add(shaft);
                const cap = new THREE.Mesh(new THREE.ConeGeometry(1.0, 2.6, 4), darkStone);
                cap.position.y = 19.3; ob.add(cap);
                const base = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.8, 1.2, 8), darkStone);
                base.position.y = 0.6; ob.add(base);
                ob.position.set(x, 0, z);
                addG(ob);
                this.colliders.push({ x, z, radius: 1.3, type: 'realm_obelisk' });
            }

            // Círculo de runas no centro da arena (atrás do Rei)
            const runeRing = new THREE.Mesh(new THREE.RingGeometry(9.5, 12, 80), runeMat);
            runeRing.rotation.x = -Math.PI / 2;
            runeRing.position.set(KING_HOME.x, 0.05, KING_HOME.z);
            addG(runeRing);
            this._runeRing = runeRing;

            // Anel de espinhos no topo da muralha da arena
            const spikeCount = 72;
            const spikes = new THREE.InstancedMesh(new THREE.ConeGeometry(0.4, 2.2, 5), darkStone, spikeCount);
            const m4 = new THREE.Matrix4();
            for (let i = 0; i < spikeCount; i++) {
                const a = (i / spikeCount) * Math.PI * 2;
                m4.makeTranslation(Math.cos(a) * (ARENA_R - 0.4), 17.1, Math.sin(a) * (ARENA_R - 0.4));
                spikes.setMatrixAt(i, m4);
            }
            addG(spikes);

            // Torres extras na muralha do castelo e na arena
            const CZ = -135;
            for (const [x, z] of [[0, CZ + 60], [0, CZ - 60], [60, CZ], [-60, CZ]]) {
                const t = new THREE.Group();
                const body = new THREE.Mesh(new THREE.CylinderGeometry(4, 4.6, 26, 12), litStone);
                body.position.y = 13; body.castShadow = true; t.add(body);
                const roof = new THREE.Mesh(new THREE.ConeGeometry(5.2, 9, 12), new THREE.MeshStandardMaterial({ color: 0x3a0c10, roughness: 0.7 }));
                roof.position.y = 30.5; t.add(roof);
                t.position.set(x, 0, z);
                addG(t);
            }

            // Ruínas: arcos quebrados e colunas caídas
            for (let i = 0; i < 10; i++) {
                const a = rnd() * Math.PI * 2, d = 22 + rnd() * 30;
                const x = Math.cos(a) * d, z = Math.sin(a) * d;
                if (Math.abs(x) < 9 && z > 8) continue;
                if (Math.hypot(x - THRONE.x, z - THRONE.z) < 9) continue;
                const col = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 5 + rnd() * 4, 9), darkStone);
                col.position.set(x, 2.5, z);
                col.castShadow = true;
                addG(col);
                this.colliders.push({ x, z, radius: 1.0, type: 'realm_ruin' });
                const fallen = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.0, 6, 9), darkStone);
                fallen.rotation.z = Math.PI / 2;
                fallen.rotation.y = rnd() * Math.PI;
                fallen.position.set(x + 4, 0.9, z + 2);
                addG(fallen);
            }

            // Formações de rocha (estalagmites) em grupos
            for (let i = 0; i < 26; i++) {
                const a = rnd() * Math.PI * 2, d = 14 + rnd() * 40;
                const x = Math.cos(a) * d, z = Math.sin(a) * d;
                if (Math.abs(x) < 9 && z > 8) continue;
                if (Math.hypot(x - THRONE.x, z - THRONE.z) < 8) continue;
                const h = 2 + rnd() * 4;
                const sp = new THREE.Mesh(new THREE.ConeGeometry(0.8 + rnd() * 0.8, h, 6), basaltMat);
                sp.position.set(x, h / 2, z);
                sp.castShadow = true;
                addG(sp);
            }

            // Brasas subindo (partículas leves)
            const EMB = 420;
            const embPos = new Float32Array(EMB * 3);
            this._embBase = new Float32Array(EMB * 3);
            for (let i = 0; i < EMB; i++) {
                const a = rnd() * Math.PI * 2, d = rnd() * 52;
                this._embBase[i * 3] = Math.cos(a) * d;
                this._embBase[i * 3 + 1] = rnd() * 22;
                this._embBase[i * 3 + 2] = Math.sin(a) * d;
                embPos[i * 3] = this._embBase[i * 3];
                embPos[i * 3 + 1] = this._embBase[i * 3 + 1];
                embPos[i * 3 + 2] = this._embBase[i * 3 + 2];
            }
            const embGeo = new THREE.BufferGeometry();
            embGeo.setAttribute('position', new THREE.BufferAttribute(embPos, 3));
            this._embPts = new THREE.Points(embGeo, new THREE.PointsMaterial({
                color: 0xff8a3a, size: 0.45, transparent: true, opacity: 0.9, depthWrite: false,
                blending: THREE.AdditiveBlending, sizeAttenuation: true
            }));
            addG(this._embPts);

            // Fumaça do vulcão (sprites que sobem e se dissipam)
            const smokeC = document.createElement('canvas');
            smokeC.width = smokeC.height = 64;
            const sg = smokeC.getContext('2d');
            const sgr = sg.createRadialGradient(32, 32, 0, 32, 32, 32);
            sgr.addColorStop(0, 'rgba(60,40,40,0.8)');
            sgr.addColorStop(1, 'rgba(30,15,15,0)');
            sg.fillStyle = sgr; sg.fillRect(0, 0, 64, 64);
            const smokeMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(smokeC), transparent: true, opacity: 0.5, depthWrite: false, fog: true });
            const vA = Math.PI * 0.62, vD = 235;
            this._smoke = [];
            for (let i = 0; i < 12; i++) {
                const sp = new THREE.Sprite(smokeMat);
                S.add(sp);
                this._groups.push(sp);
                this._smoke.push({ sp, phase: i / 12, x: Math.cos(vA) * vD, z: Math.sin(vA) * vD });
            }

            // Enxame de morcegos demoníacos (wyverns pequenos) além dos monstros grandes
            const skin = new THREE.MeshStandardMaterial({ color: 0x2a0c10, roughness: 0.6, emissive: 0x180202 });
            const eyes = eyeMat;
            const mem = new THREE.MeshStandardMaterial({ color: 0x2a0508, roughness: 0.85, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
            for (let i = 0; i < 14; i++) {
                const { group, wings } = makeWyvern(skin, eyes, mem);
                const s = 0.35 + rnd() * 0.25;
                group.scale.set(s, s, s);
                addG(group);
                this._flyers.push({
                    group, wings, a0: rnd() * Math.PI * 2, R: 14 + rnd() * 26,
                    h: 24 + rnd() * 10, w: 0.25 + rnd() * 0.2,
                    sign: rnd() < 0.5 ? -1 : 1, phase: rnd() * 6
                });
            }
            // Wyverns maiores acima do castelo
            for (let i = 0; i < 4; i++) {
                const { group, wings } = makeWyvern(skin, eyes, mem);
                group.scale.set(2.2, 2.2, 2.2);
                addG(group);
                this._flyers.push({
                    group, wings, a0: rnd() * Math.PI * 2, R: 70 + rnd() * 30,
                    h: 46 + rnd() * 14, w: 0.05 + rnd() * 0.04,
                    sign: rnd() < 0.5 ? -1 : 1, phase: rnd() * 6
                });
            }
        }

        /** Cenário de fundo: céu, montanhas, vulcão, cavernas, castelo e monstros voando. */
        _buildDetails() {
            const S = this.scene;
            const addG = (o) => { S.add(o); this._groups.push(o); return o; };

            // Céu em cúpula (sem névoa) e lua vermelha
            const skyTex = makeImgTex(256, skyFn, null);
            this._skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false });
            const sky = new THREE.Mesh(new THREE.SphereGeometry(265, 32, 16), this._skyMat);
            addG(sky);
            const moonC = document.createElement('canvas');
            moonC.width = moonC.height = 128;
            const mg = moonC.getContext('2d');
            const mgr = mg.createRadialGradient(64, 64, 0, 64, 64, 64);
            mgr.addColorStop(0, 'rgba(255,200,160,1)');
            mgr.addColorStop(0.35, 'rgba(255,90,40,0.8)');
            mgr.addColorStop(1, 'rgba(255,40,10,0)');
            mg.fillStyle = mgr; mg.fillRect(0, 0, 128, 128);
            const moon = new THREE.Sprite(new THREE.SpriteMaterial({
                map: new THREE.CanvasTexture(moonC), transparent: true, depthWrite: false,
                blending: THREE.AdditiveBlending, fog: false
            }));
            moon.position.set(-120, 120, -200);
            moon.scale.set(90, 90, 1);
            addG(moon);

            // Materiais compartilhados
            const basaltMountainTex = makeImgTex(256, basaltFn, [3, 3]);
            const stoneTex = makeImgTex(256, stoneFn, [2, 2]);
            const windowTex = makeImgTex(256, windowFn, [1, 1]);
            this._lavaTex = makeImgTex(256, lavaFn, [2, 2]);
            const stoneMat = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.92, metalness: 0.04 });
            const litStoneMat = new THREE.MeshStandardMaterial({
                map: stoneTex, emissiveMap: windowTex, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.92
            });
            const roofMat = new THREE.MeshStandardMaterial({ color: 0x3a0c10, roughness: 0.7, metalness: 0.25 });
            const bannerMat = new THREE.MeshStandardMaterial({ color: 0x8a0f14, roughness: 0.95, side: THREE.DoubleSide });
            const mountainMat = new THREE.MeshStandardMaterial({ map: basaltMountainTex, color: 0x8a5a4c, roughness: 1, flatShading: true });
            const boneMat = new THREE.MeshStandardMaterial({ color: 0xd8cbb0, roughness: 0.8 });
            const charMat = new THREE.MeshStandardMaterial({ color: 0x1a1010, roughness: 1 });
            const ironMat = new THREE.MeshStandardMaterial({ color: 0x2c2c32, roughness: 0.5, metalness: 0.7 });
            const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffa040 });
            const skinMat = new THREE.MeshStandardMaterial({ color: 0x4a1a1a, roughness: 0.55, metalness: 0.1, emissive: 0x200404 });
            const membraneMat = new THREE.MeshStandardMaterial({ color: 0x3a0a0e, roughness: 0.8, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
            const lavaMat = new THREE.MeshBasicMaterial({ map: this._lavaTex });
            const torchC = document.createElement('canvas');
            torchC.width = torchC.height = 64;
            const tg = torchC.getContext('2d');
            const tgr = tg.createRadialGradient(32, 32, 0, 32, 32, 32);
            tgr.addColorStop(0, 'rgba(255,150,60,1)');
            tgr.addColorStop(1, 'rgba(255,60,20,0)');
            tg.fillStyle = tgr; tg.fillRect(0, 0, 64, 64);
            const flameMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(torchC), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });

            // Chão: basalto rachado (maior que a arena, para o horizonte)
            const groundTex = makeImgTex(256, basaltFn, [40, 40]);
            const ground = new THREE.Mesh(
                new THREE.PlaneGeometry(480, 480),
                new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.96, metalness: 0.02 })
            );
            ground.rotation.x = -Math.PI / 2;
            ground.receiveShadow = true;
            addG(ground);

            // Montanhas vulcânicas em anel (fora da arena); o setor do castelo fica livre
            const castleAng = -Math.PI / 2;
            const normA = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
            const mountains = [];
            for (let i = 0; i < 16; i++) {
                const a = (i / 16) * Math.PI * 2 + rnd() * 0.2;
                if (Math.abs(normA(a - castleAng)) < 0.42) continue;
                mountains.push({ a, d: 200 + rnd() * 30, base: 38 + rnd() * 30, h: 60 + rnd() * 70 });
            }
            for (const m of mountains) {
                const mesh = new THREE.Mesh(makeRockyGeo(3), mountainMat);
                mesh.scale.set(m.base, m.h, m.base);
                mesh.position.set(Math.cos(m.a) * m.d, 0, Math.sin(m.a) * m.d);
                mesh.castShadow = true;
                addG(mesh);
            }

            // Vulcão com cratera incandescente (ao fundo, à esquerda)
            const vA = Math.PI * 0.62, vD = 235, vB = 95, vH = 165;
            const volcano = new THREE.Mesh(makeRockyGeo(3), mountainMat);
            volcano.scale.set(vB, vH, vB);
            volcano.position.set(Math.cos(vA) * vD, 0, Math.sin(vA) * vD);
            addG(volcano);
            const crater = new THREE.Mesh(new THREE.CircleGeometry(vB * 0.14, 24), lavaMat);
            crater.rotation.x = -Math.PI / 2;
            crater.position.set(Math.cos(vA) * vD, vH * 0.9, Math.sin(vA) * vD);
            addG(crater);

            // Cavernas nas encostas voltadas para a arena
            const rockMat = new THREE.MeshStandardMaterial({ color: 0x2a1614, roughness: 1 });
            for (const m of mountains.slice(0, 4)) {
                const ox = Math.cos(m.a), oz = Math.sin(m.a);
                const cave = new THREE.Group();
                cave.position.set(ox * (m.d - m.base * 0.95), 3.5, oz * (m.d - m.base * 0.95));
                cave.rotation.y = Math.atan2(-ox, -oz);
                const rim = new THREE.Mesh(new THREE.TorusGeometry(4.2, 1.5, 8, 18), rockMat);
                rim.scale.set(1, 1.1, 0.7);
                rim.castShadow = true;
                cave.add(rim);
                const mouth = new THREE.Mesh(new THREE.CircleGeometry(3.4, 20), new THREE.MeshBasicMaterial({ color: 0x000000 }));
                mouth.position.z = 0.2;
                cave.add(mouth);
                const ember = new THREE.Sprite(flameMat);
                ember.scale.set(4, 4, 1);
                ember.position.set(0, -0.6, 1.2);
                cave.add(ember);
                addG(cave);
            }

            // Castelo abandonado do Rei ao norte, atrás do trono
            const CZ = -135, CX = 0;
            const castle = new THREE.Group();
            const keep = new THREE.Mesh(new THREE.BoxGeometry(36, 34, 36), litStoneMat);
            keep.position.set(CX, 17, CZ);
            keep.castShadow = true;
            castle.add(keep);
            const keepRoof = new THREE.Mesh(new THREE.ConeGeometry(28, 16, 4), roofMat);
            keepRoof.rotation.y = Math.PI / 4;
            keepRoof.position.set(CX, 42, CZ);
            keepRoof.castShadow = true;
            castle.add(keepRoof);
            for (const [tx, tz] of [[-19, -19], [19, -19], [-19, 19], [19, 19]]) {
                const tw = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 6, 48, 16), litStoneMat);
                tw.position.set(CX + tx, 24, CZ + tz);
                tw.castShadow = true;
                castle.add(tw);
                const tr = new THREE.Mesh(new THREE.ConeGeometry(7, 12, 12), roofMat);
                tr.position.set(CX + tx, 54, CZ + tz);
                castle.add(tr);
            }
            const wallSpecs = [
                [120, 14, 3, 0, 7, CZ + 60],   // sul (voltado para a arena)
                [120, 14, 3, 0, 7, CZ - 60],   // norte
                [3, 14, 120, 60, 7, CZ],       // leste
                [3, 14, 120, -60, 7, CZ]       // oeste
            ];
            for (const [w, h, d, x, y, z] of wallSpecs) {
                const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stoneMat);
                wall.position.set(CX + x, y, z);
                wall.castShadow = true;
                wall.receiveShadow = true;
                castle.add(wall);
            }
            // Ameias em instanciamento (um draw call)
            const merlonCount = 4 * 30;
            const merlons = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2.4, 3.2), stoneMat, merlonCount);
            const mm = new THREE.Matrix4();
            let mi = 0;
            for (let i = 0; i < 30; i++) {
                const off = -58 + i * 4;
                mm.makeTranslation(CX + off, 15.2, CZ + 60); merlons.setMatrixAt(mi++, mm);
                mm.makeTranslation(CX + off, 15.2, CZ - 60); merlons.setMatrixAt(mi++, mm);
                mm.makeTranslation(CX + 60, 15.2, CZ + off); merlons.setMatrixAt(mi++, mm);
                mm.makeTranslation(CX - 60, 15.2, CZ + off); merlons.setMatrixAt(mi++, mm);
            }
            castle.add(merlons);
            // Portão escuro na muralha sul, com brasa dentro
            const gateDoor = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ color: 0x050205 }));
            gateDoor.position.set(CX, 4.5, CZ + 61.55);
            castle.add(gateDoor);
            // Bandeiras vermelhas
            for (const [bx, by, bz, ry] of [[-10, 26, CZ + 18.2, 0], [10, 26, CZ + 18.2, 0], [0, 26, CZ + 18.2, 0], [18.2, 26, CZ, Math.PI / 2], [-18.2, 26, CZ, -Math.PI / 2]]) {
                const b = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 10), bannerMat);
                b.position.set(CX + bx, by, bz);
                b.rotation.y = ry;
                castle.add(b);
            }
            addG(castle);
            const gateTorch = new THREE.Sprite(flameMat);
            gateTorch.scale.set(7, 7, 1);
            gateTorch.position.set(CX, 6, CZ + 60.5);
            addG(gateTorch);
            this._flames = this._flames || [];
            this._flames.push({ sprite: gateTorch, phase: 1.3 });

            // Prédios demoníacos dentro da arena (colisão AABB)
            const towerSpots = [];
            for (let tries = 0; tries < 200 && towerSpots.length < 8; tries++) {
                const a = rnd() * Math.PI * 2, d = 36 + rnd() * 16;
                const x = Math.cos(a) * d, z = Math.sin(a) * d;
                if (Math.abs(x) < 9 && z > 8) continue;           // corredor da chegada
                if (Math.hypot(x - THRONE.x, z - THRONE.z) < 14) continue;
                if (towerSpots.some(p => Math.hypot(p.x - x, p.z - z) < 14)) continue;
                towerSpots.push({ x, z });
            }
            for (const p of towerSpots) {
                const w = 5 + rnd() * 3, d = 5 + rnd() * 3, h = 14 + rnd() * 14;
                const t = makeDemonTower(stoneMat, litStoneMat, roofMat, w, d, h);
                t.position.set(p.x, 0, p.z);
                addG(t);
                this.colliders.push({ x: p.x, z: p.z, halfW: w / 2 + 0.3, halfD: d / 2 + 0.3, type: 'realm_building' });
            }

            // Árvores mortas carbonizadas
            for (let i = 0, placed = 0; i < 60 && placed < 14; i++) {
                const a = rnd() * Math.PI * 2, d = 18 + rnd() * 36;
                const x = Math.cos(a) * d, z = Math.sin(a) * d;
                if (Math.abs(x) < 9 && z > 8) continue;
                if (Math.hypot(x - THRONE.x, z - THRONE.z) < 10) continue;
                if (towerSpots.some(p => Math.abs(p.x - x) < 7 && Math.abs(p.z - z) < 7)) continue;
                const tree = makeDeadTree(charMat);
                tree.position.set(x, 0, z);
                tree.rotation.y = rnd() * Math.PI * 2;
                addG(tree);
                this.colliders.push({ x, z, radius: 0.8, type: 'realm_tree' });
                placed++;
            }

            // Braseiros ao longo do caminho
            for (let i = 0; i < 8; i++) {
                const a = (i / 8) * Math.PI * 2 + 0.2;
                const x = Math.cos(a) * 30, z = Math.sin(a) * 30;
                if (Math.abs(x) < 9 && z > 8) continue;
                const br = new THREE.Group();
                const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, 3.2, 8), ironMat);
                pole.position.y = 1.6;
                br.add(pole);
                const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.5, 0.9, 12), ironMat);
                bowl.position.y = 3.4;
                br.add(bowl);
                br.position.set(x, 0, z);
                addG(br);
                const fl = new THREE.Sprite(flameMat);
                fl.position.set(x, 5.2, z);
                addG(fl);
                this._flames.push({ sprite: fl, phase: i * 1.7 });
                this.colliders.push({ x, z, radius: 0.9, type: 'realm_brazier' });
            }

            // Pilares de caveiras em volta do trono (lado da arena, não o do Rei)
            for (let i = 0; i < 6; i++) {
                const a = (i / 6) * Math.PI * 2;
                const x = THRONE.x + Math.cos(a) * 9, z = THRONE.z + Math.sin(a) * 9;
                if (z > -1) continue;
                addG(makeSkullSpike(boneMat, eyeMat)).position.set(x, 0, z);
                this.colliders.push({ x, z, radius: 0.5, type: 'realm_skull' });
            }

            // Ossos espalhados pelo chão
            for (let i = 0; i < 40; i++) {
                const a = rnd() * Math.PI * 2, d = 12 + rnd() * 44;
                const x = Math.cos(a) * d, z = Math.sin(a) * d;
                const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.2 + rnd(), 5), boneMat);
                bone.rotation.set(Math.PI / 2, rnd() * Math.PI, 0);
                bone.position.set(x, 0.12, z);
                addG(bone);
            }

            // Monstros voando em órbita sobre a arena
            this._flyers = [];
            for (let i = 0; i < 7; i++) {
                const { group, wings } = makeWyvern(skinMat, eyeMat, membraneMat);
                const s = 0.9 + rnd() * 0.5;
                group.scale.set(s, s, s);
                addG(group);
                this._flyers.push({
                    group, wings, a0: rnd() * Math.PI * 2, R: 26 + rnd() * 30,
                    h: 18 + rnd() * 10, w: 0.12 + rnd() * 0.12,
                    sign: rnd() < 0.5 ? -1 : 1, phase: rnd() * 6
                });
            }
        }


        async build() {
            this._buildDetails();
            this._buildDetails2();
            // Parede da arena: cilindro escuro sem tampa + colisores em anel
            const wallTex = makeTex(256, drawObsidian, [12, 1]);
            const wall = new THREE.Mesh(
                new THREE.CylinderGeometry(ARENA_R, ARENA_R, 16, 64, 1, true),
                new THREE.MeshStandardMaterial({ map: wallTex, color: 0x6a3a34, roughness: 0.9, side: THREE.DoubleSide })
            );
            wall.position.y = 8;
            this.scene.add(wall);
            this._meshes.push(wall);
            const segs = 70;
            for (let i = 0; i < segs; i++) {
                const a = (i / segs) * Math.PI * 2;
                this.colliders.push({ x: Math.cos(a) * (ARENA_R + 1), z: Math.sin(a) * (ARENA_R + 1), radius: 3.2, type: 'realm_edge' });
            }

            // Poças de lava (decoração brilhante, fora do caminho principal)
            const lavaMat = new THREE.MeshBasicMaterial({ map: this._lavaTex, color: 0xffffff });
            const rimMat = new THREE.MeshStandardMaterial({ color: 0x2a0d08, roughness: 0.8 });
            let placed = 0;
            for (let tries = 0; tries < 200 && placed < 9; tries++) {
                const a = rnd() * Math.PI * 2, d = 26 + rnd() * 26;
                const x = Math.cos(a) * d, z = Math.sin(a) * d;
                if (Math.abs(x) < 7 && z > 14) continue;     // mantém o caminho até o trono livre
                const r = 3 + rnd() * 4;
                const rim = new THREE.Mesh(new THREE.CircleGeometry(r + 0.8, 28), rimMat);
                rim.rotation.x = -Math.PI / 2;
                rim.position.set(x, 0.01, z);
                const pool = new THREE.Mesh(new THREE.CircleGeometry(r, 28), lavaMat);
                pool.rotation.x = -Math.PI / 2;
                pool.position.set(x, 0.03, z);
                this.scene.add(rim, pool);
                this._meshes.push(rim, pool);
                placed++;
            }

            // Pilares de basalto em dois anéis (colisão circular)
            const pillarMat = new THREE.MeshStandardMaterial({ map: wallTex, color: 0x4a2622, roughness: 0.85 });
            for (const [radius, count, offset] of [[22, 10, 0], [40, 14, 0.2]]) {
                for (let i = 0; i < count; i++) {
                    const a = (i / count) * Math.PI * 2 + offset;
                    const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
                    if (Math.abs(x) < 3 && z > 30) continue;
                    const h = 8 + rnd() * 4;
                    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, h, 10), pillarMat);
                    p.position.set(x, h / 2, z);
                    p.castShadow = true;
                    this.scene.add(p);
                    this._meshes.push(p);
                    this.colliders.push({ x, z, radius: 1.1, type: 'realm_pillar' });
                }
            }

            // Trono de obsidiana negra com veios de lava, apoios de braço e encosto com espinhos dourados
            const thr = new THREE.Group();
            thr.position.set(THRONE.x, 0, THRONE.z);
            const obsTex = (() => {
                const c = document.createElement('canvas'); c.width = c.height = 256;
                const g = c.getContext('2d');
                g.fillStyle = '#1b1118'; g.fillRect(0, 0, 256, 256);
                for (let i = 0; i < 220; i++) { g.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${0.05 + Math.random() * 0.12})`; g.lineWidth = 0.6 + Math.random(); const y = Math.random() * 256; g.beginPath(); g.moveTo(0, y); g.lineTo(256, y + (Math.random() - 0.5) * 10); g.stroke(); }
                g.strokeStyle = 'rgba(255,80,20,0.8)'; g.lineWidth = 1.6;
                for (let i = 0; i < 9; i++) { let x = Math.random() * 256, y = Math.random() * 256; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 50; y += (Math.random() - 0.5) * 50; g.lineTo(x, y); } g.stroke(); }
                const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); return t;
            })();
            const obsidian = new THREE.MeshStandardMaterial({ map: obsTex, color: 0xffffff, roughness: 0.32, metalness: 0.25, emissive: 0x2a0406, emissiveIntensity: 0.7 });
            const gold = new THREE.MeshStandardMaterial({ color: 0xd4a017, roughness: 0.3, metalness: 0.9, emissive: 0x3a2200, emissiveIntensity: 0.3 });
            const addT = (geo, mat, x, y, z) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; thr.add(o); return o; };
            // Degraus do estrado (topo em y = 1.2, onde o rei fica sentado)
            addT(new THREE.CylinderGeometry(4.6, 4.9, 0.5, 32), obsidian, 0, 0.25, 0);
            addT(new THREE.CylinderGeometry(3.9, 4.6, 0.7, 32), obsidian, 0, 0.85, 0);
            addT(new THREE.TorusGeometry(3.95, 0.12, 8, 40).rotateX(Math.PI / 2), gold, 0, 1.2, 0);
            // Assento (topo em y = 2.15)
            addT(new THREE.BoxGeometry(3.4, 0.95, 2.3), obsidian, 0, 1.675, -0.05);
            addT(new THREE.BoxGeometry(3.6, 0.12, 2.5), gold, 0, 2.15, -0.05);
            // Apoios de braço (topo em y = 3.12), com punho dourado na ponta
            for (const sx of [-1, 1]) {
                addT(new THREE.BoxGeometry(0.8, 0.97, 2.0), obsidian, sx * 1.2, 2.635, 0.5);
                addT(new THREE.BoxGeometry(0.9, 0.12, 2.1), gold, sx * 1.2, 3.12, 0.5);
                addT(new THREE.SphereGeometry(0.22, 16, 12), gold, sx * 1.2, 3.25, 1.6);
            }
            // Encosto alto (y de 2.15 a 8.2) com moldura dourada
            addT(new THREE.BoxGeometry(4.2, 6.05, 0.7), obsidian, 0, 5.175, -1.0);
            for (const sx of [-1, 1]) addT(new THREE.BoxGeometry(0.2, 6.1, 0.85), gold, sx * 2.1, 5.2, -1.0);
            addT(new THREE.BoxGeometry(4.6, 0.25, 0.9), gold, 0, 8.2, -1.0);
            // Espinhos no topo do encosto (o central é o mais alto)
            for (const sx of [-1.8, -0.9, 0, 0.9, 1.8]) {
                const h = sx === 0 ? 3.2 : 1.8;
                const sp = new THREE.Mesh(new THREE.ConeGeometry(0.24, h, 8), obsidian);
                sp.position.set(sx, 8.2 + h / 2, -1.0);
                sp.castShadow = true;
                thr.add(sp);
            }
            this.scene.add(thr);
            this._groups.push(thr);
            this.colliders.push({ x: THRONE.x, z: THRONE.z, radius: 4.6, type: 'realm_throne' });

            // Arcos de chegada (sul) e luzes de tocha
            const gate = makePortalVisual(this.scene, SPAWN.x, SPAWN.z - 2.5, 0xff3b1f);
            this._groups.push(gate.group);
            this._gateSwirl = gate.swirl;
            this.colliders.push({ x: SPAWN.x - 1.7, z: SPAWN.z - 2.5, halfW: 0.6, halfD: 0.6, type: 'realm_gate' });
            this.colliders.push({ x: SPAWN.x + 1.7, z: SPAWN.z - 2.5, halfW: 0.6, halfD: 0.6, type: 'realm_gate' });

            const torchTex = (() => {
                const c = document.createElement('canvas');
                c.width = c.height = 64;
                const g = c.getContext('2d');
                const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
                gr.addColorStop(0, 'rgba(255,120,50,0.95)');
                gr.addColorStop(1, 'rgba(255,60,20,0)');
                g.fillStyle = gr;
                g.fillRect(0, 0, 64, 64);
                return new THREE.CanvasTexture(c);
            })();
            const torchMat = new THREE.SpriteMaterial({ map: torchTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
            for (let i = 0; i < 12; i++) {
                const a = (i / 12) * Math.PI * 2;
                const s = new THREE.Sprite(torchMat);
                s.scale.set(3, 3, 1);
                s.position.set(Math.cos(a) * 52, 9, Math.sin(a) * 52);
                this.scene.add(s);
                this._groups.push(s);
            }

            // Baús escondidos perto da parede
            for (let i = 0; i < 5; i++) {
                const a = (i / 5) * Math.PI * 2 + 0.6;
                const d = 44 + rnd() * 8;
                const x = Math.cos(a) * d, z = Math.sin(a) * d;
                const ch = makeChest(this.scene);
                ch.position.set(x, 0, z);
                ch.rotation.y = rnd() * Math.PI * 2;
                ch.name = 'realm_chest_' + i;
                this.chests.push(ch);
                this._groups.push(ch);
                this.colliders.push({ x, z, radius: 0.6, type: 'realm_chest' });
            }

            // Demônios do reino (monstros comuns), no meio e nas bordas
            const kinds = ['orc', 'skeleton', 'shadow', 'goblin', 'spider', 'troll'];
            for (let i = 0; i < 14; i++) {
                const a = rnd() * Math.PI * 2;
                const d = 20 + rnd() * 30;
                const x = Math.cos(a) * d, z = Math.sin(a) * d;
                if (Math.hypot(x - KING_HOME.x, z - KING_HOME.z) < 14) continue;
                if (Math.abs(x) < 7 && z > 14) continue;
                this.monsterSpawns.push({ x, z, type: kinds[i % kinds.length] });
            }

            // Portal de saída, perto da chegada
            const exitGate = makePortalVisual(this.scene, 0, SPAWN.z - 10, 0x7c3aed);
            this._groups.push(exitGate.group);
            this._exitSwirl = exitGate.swirl;
            this._dungeonPts.push({
                kind: 'exit', x: 0, z: SPAWN.z - 8.4, y: 0, radius: 2.4,
                label: 'Sair do Reino Demoníaco',
                run: (g) => ReinoDemoniaco.leave(g)
            });

            this._built = true;
        }

        /** Ponto de interação mais próximo (mesmo contrato do labirinto). */
        getDungeonInteract(px, py, pz) {
            let best = null, bd = Infinity;
            for (const pt of this._dungeonPts) {
                if (Math.abs(py - pt.y) > 3) continue;
                const dx = px - pt.x, dz = pz - pt.z;
                const d2 = dx * dx + dz * dz;
                if (d2 < pt.radius * pt.radius && d2 < bd) { bd = d2; best = pt; }
            }
            return best ? { label: best.label, run: best.run } : null;
        }

        dispose() {
            for (const m of this._meshes) {
                this.scene.remove(m);
                if (m.geometry) m.geometry.dispose();
                if (m.material) {
                    if (m.material.map) m.material.map.dispose();
                    m.material.dispose();
                }
            }
            for (const g of this._groups) {
                this.scene.remove(g);
                g.traverse(o => {
                    if (o.geometry) o.geometry.dispose();
                    if (o.material) {
                        if (o.material.map) o.material.map.dispose();
                        o.material.dispose();
                    }
                });
            }
            this._meshes = [];
            this._groups = [];
            this.chests = [];
            this.colliders = [];
        }
    }

    // ---------------- Transições ----------------
    const ReinoDemoniaco = {
        async enter(game) {
            if (game._mapTransitioning) return;
            game._mapTransitioning = true;
            game.isPaused = true;
            game.showToast('Atravessando o portal demoníaco...', 'red');
            try {
                for (const key of ['blacksmithShop', 'npcShopManager', 'npcManager', 'enemyManager', 'banditManager', 'reiDemonio']) {
                    if (game[key] && typeof game[key].dispose === 'function') game[key].dispose();
                    game[key] = null;
                }
                game.npcs = [];
                game.elder = null;
                if (game.world && typeof game.world.dispose === 'function') game.world.dispose();
                if (typeof game._sweepSceneForNewMap === 'function') game._sweepSceneForNewMap();

                const world = new WorldReinoDemoniaco(game.scene);
                await world.build();
                game.world = world;
                game.player.world = world;
                game.mapId = 7;

                const s = world.spawnPoint;
                game.player.position.set(s.x, 0, s.z);
                game.player.velocity.set(0, 0, 0);
                game.player.group.position.copy(game.player.position);
                if (game.orbitCam) game.orbitCam.yaw = 0;

                if (typeof EnemyManager !== 'undefined') {
                    game.enemyManager = new EnemyManager(game.scene, world, game.player, {
                        spawns: world.monsterSpawns,
                        onPlayerHit: (dmg) => {
                            const o = document.getElementById('damage-overlay');
                            if (o) {
                                o.style.opacity = '1';
                                setTimeout(() => o.style.opacity = '0', 200);
                            }
                            if (game.player.hp <= 0) game.triggerPlayerDeath();
                        }
                    });
                    await game.enemyManager.spawn(() => {});
                }

                // O Rei Demônio fica no reino, em frente ao trono
                if (typeof MonstroCavernaManager !== 'undefined') {
                    game.reiDemonio = new MonstroCavernaManager(game.scene, world, game.player, {
                        seatHeight: 1.2,   // sentado no assento do trono (topo da base)
                        onPlayerHit: () => {
                            const o = document.getElementById('damage-overlay');
                            if (o) {
                                o.style.opacity = '1';
                                setTimeout(() => o.style.opacity = '0', 200);
                            }
                            if (game.player.hp <= 0) game.triggerPlayerDeath();
                        }
                    });
                    await game.reiDemonio.spawn(world.throneSpot.x, world.throneSpot.z);
                }

                game.scene.fog = new THREE.FogExp2(0x6a2c1c, 0.003);
                game.scene.background = new THREE.Color(0x3a1610);

                game.showToast('Reino Demoníaco — o Rei Demônio governa daqui.', 'red');
            } catch (err) {
                console.error('[ReinoDemoniaco]', err);
                game.showToast('Erro ao carregar o Reino Demoníaco', 'red');
            }
            game.isPaused = false;
            game._mapTransitioning = false;
        },

        /** Céu vermelho e luz de brasas (só no reino); devolve false fora dele. */
        atmosphere(game) {
            if (game.mapId !== 7) return false;
            game.sunLight.intensity = 0.65;
            game.sunLight.color.setHex(0xff8a5a);
            game.ambientLight.intensity = 0.95;
            game.ambientLight.color.setHex(0xff9a7a);
            game.moonLight.intensity = 0.5;
            if (game.sunMesh) game.sunMesh.visible = false;
            if (game.cloudGroup) game.cloudGroup.visible = false;
            return true;
        },

        async leave(game) {
            if (game._mapTransitioning) return;
            if (game.reiDemonio) {
                game.reiDemonio.dispose();
                game.reiDemonio = null;
            }
            await game.transitionToMap1();
            game.sunLight.color.setHex(0xfff5e6);
            game.ambientLight.color.setHex(0xffffff);
            // Volta ao lado de dentro do portão na muralha da vila
            const s = game.world && game.world._realmGateSpot;
            if (s && game.player) {
                const h = game.world.getTerrainHeight(s.x, s.z);
                game.player.position.set(s.x, h, s.z);
                game.player.velocity.set(0, 0, 0);
                game.player.group.position.copy(game.player.position);
            }
        }
    };

    global.WorldReinoDemoniaco = WorldReinoDemoniaco;
    global.ReinoDemoniaco = ReinoDemoniaco;
})(typeof window !== 'undefined' ? window : globalThis);
