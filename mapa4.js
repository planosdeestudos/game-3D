/**
 * mapa4.js — Caverna do Dragão (mapId 5)
 * Vulcões, montanhas, lava, fogo e caverna do covil. Acesso pelo portão oeste da vila.
 * Depende de: THREE, mapa.js (WorldMap). O dragão fica em dragao.js.
 */
(function (global) {
    'use strict';

    const rnd = (a, b) => a + Math.random() * (b - a);
    const rock = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.95, flatShading: true });
    const glow = (color, opacity) => new THREE.MeshBasicMaterial({
        color, transparent: opacity != null, opacity: opacity != null ? opacity : 1,
        depthWrite: opacity == null, side: THREE.DoubleSide
    });
    function add(parent, geo, mat, x, y, z) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        parent.add(m);
        return m;
    }
    function makeSign(text, color) {
        const c = document.createElement('canvas');
        c.width = 512; c.height = 96;
        const g = c.getContext('2d');
        g.fillStyle = 'rgba(15,5,3,0.92)'; g.fillRect(0, 0, 512, 96);
        g.strokeStyle = color; g.lineWidth = 6; g.strokeRect(5, 5, 502, 86);
        g.fillStyle = color; g.font = 'bold 40px sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(text, 256, 50);
        return new THREE.Mesh(new THREE.PlaneGeometry(9, 1.7),
            new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), side: THREE.DoubleSide }));
    }
    function makeFlame(scale) {
        const g = new THREE.Group();
        add(g, new THREE.ConeGeometry(0.7, 2.2, 7), glow(0xff4a00, 0.8), 0, 1.1, 0);
        add(g, new THREE.ConeGeometry(0.4, 1.4, 7), glow(0xffd23f, 0.9), 0, 0.8, 0);
        g.scale.setScalar(scale);
        g.userData.s = scale;
        return g;
    }
    /** Boca de caverna: arco de pedras voltado para +Z */
    function makeCaveMouth(size) {
        const g = new THREE.Group();
        const mat = rock(0x2b2220);
        for (let i = 0; i <= 10; i++) {
            const a = (i / 10) * Math.PI;
            const b = add(g, new THREE.DodecahedronGeometry(size * rnd(0.32, 0.44), 0), mat,
                Math.cos(a) * size, Math.sin(a) * size, 0);
            b.rotation.set(rnd(0, 3), rnd(0, 3), rnd(0, 3));
        }
        add(g, new THREE.CircleGeometry(size * 0.95, 20, 0, Math.PI), glow(0x120403), 0, 0, -0.6);
        add(g, new THREE.CircleGeometry(size * 0.5, 16, 0, Math.PI), glow(0xff4a00, 0.45), 0, 0, -0.5);
        for (let i = -3; i <= 3; i++) {
            const s = add(g, new THREE.ConeGeometry(0.25, rnd(0.8, 1.8), 5), mat,
                i * size * 0.2, size * 0.82 - Math.abs(i) * 0.25, 0.1);
            s.rotation.x = Math.PI;
        }
        return g;
    }
    function disposeTree(obj) {
        obj.traverse(o => {
            if (o.geometry) o.geometry.dispose();
            const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
            ms.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
        });
    }

    class WorldMapDragon {
        constructor(scene) {
            this.scene = scene;
            this.cfg = {
                bound: 80, waterLevel: -20,
                wallRadius: 72, wallHeight: 10, wallThickness: 3.6, wallSegments: 80,
                gateWidth: 14, gateAngle: 0, gateLabel: 'VILA'
            };
            this.colliders = [];
            this.collectibles = [];
            this.chests = [];
            this.boats = [];
            this.root = new THREE.Group();
            this._flames = [];
            this._smoke = [];
            this._bombs = [];
            this.lavaPools = [
                { x: -30, z: 12, r: 8 }, { x: 31, z: 6, r: 9 }, { x: -36, z: -24, r: 10 },
                { x: 38, z: -28, r: 8 }, { x: 20, z: 42, r: 6 }, { x: -22, z: 45, r: 7 }
            ];
            this.spawnPoint = { x: 0, z: 58 };
        }

        getTerrainHeight(x, z) {
            const d = Math.hypot(x, z);
            let h = 2;
            if (d > 28) h += (Math.sin(x * 0.13) * Math.cos(z * 0.11) + Math.sin((x + z) * 0.07)) * 0.6
                * Math.min(1, (d - 28) / 10);
            for (const p of this.lavaPools) {
                const k = Math.hypot(x - p.x, z - p.z) / (p.r + 2);
                if (k < 1) h -= (1 - k * k) * 1.4;
            }
            if (d > 70 && !(z > 0 && Math.abs(x) < 12)) { // passagem plana no portão
                const t = d - 70;
                h += t * 0.75 + Math.abs(Math.sin(x * 0.09) * Math.cos(z * 0.08)) * Math.min(t, 20);
            }
            return h;
        }

        isInLava(pos) {
            return this.lavaPools.some(p => Math.hypot(pos.x - p.x, pos.z - p.z) < p.r * 0.85
                && pos.y < this.getTerrainHeight(pos.x, pos.z) + 0.3);
        }

        resolveRadius(x, z, bodyR = 0.6) {
            for (const c of this.colliders) {
                const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), min = c.radius + bodyR;
                if (d < min && d > 0.001) { x += dx / d * (min - d); z += dz / d * (min - d); }
            }
            return { x, z };
        }

        _solidRock(x, z, s) {
            const m = add(this.root, new THREE.DodecahedronGeometry(s, 0), this._rockMat,
                x, this.getTerrainHeight(x, z) + s * 0.4, z);
            m.rotation.set(rnd(0, 3), rnd(0, 3), rnd(0, 3));
            this.colliders.push({ x, z, radius: s * 0.85 });
        }

        async build() {
            const root = this.root;
            this._rockMat = rock(0x2e2522);

            // Terreno de basalto e cinzas
            const geo = new THREE.PlaneGeometry(300, 300, 120, 120);
            geo.rotateX(-Math.PI / 2);
            const pos = geo.attributes.position, colors = [];
            const base = new THREE.Color(), hot = new THREE.Color(0x7a2408);
            for (let i = 0; i < pos.count; i++) {
                const x = pos.getX(i), z = pos.getZ(i), y = this.getTerrainHeight(x, z);
                pos.setY(i, y);
                base.setHex(y > 14 ? 0x1a1414 : 0x3a302c).offsetHSL(0, 0, rnd(-0.04, 0.04));
                if (this.lavaPools.some(p => Math.hypot(x - p.x, z - p.z) < p.r + 3)) base.lerp(hot, 0.6);
                colors.push(base.r, base.g, base.b);
            }
            geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
            geo.computeVertexNormals();
            add(root, geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), 0, 0, 0)
                .receiveShadow = true;

            // Lagos de lava
            this._lavaMat = glow(0xff5a00);
            for (const p of this.lavaPools) {
                const y = this.getTerrainHeight(p.x, p.z) + 0.55;
                add(root, new THREE.CircleGeometry(p.r, 28), this._lavaMat, p.x, y, p.z).rotation.x = -Math.PI / 2;
                add(root, new THREE.CircleGeometry(p.r * 0.5, 16), glow(0xffb200, 0.7), p.x + 1, y + 0.03, p.z).rotation.x = -Math.PI / 2;
                const f = makeFlame(rnd(0.7, 1.1));
                f.position.set(p.x + rnd(-2, 2), y, p.z + rnd(-2, 2));
                root.add(f); this._flames.push(f);
            }

            // Cordilheira ao redor
            const mtMat = rock(0x221a19);
            for (let i = 0; i < 26; i++) {
                const a = (i / 26) * Math.PI * 2, r = rnd(98, 125), h = rnd(28, 55);
                add(root, new THREE.ConeGeometry(rnd(16, 26), h, 7), mtMat,
                    Math.sin(a) * r, h / 2 + 8, Math.cos(a) * r).rotation.y = rnd(0, 3);
            }

            // Vulcões
            const volMat = rock(0x2a1a17);
            for (const [x, z, h] of [[-62, -68, 48], [68, -60, 56], [92, 30, 40], [-90, 38, 44]]) {
                const top = h + 8;
                add(root, new THREE.CylinderGeometry(7, 27, h, 12, 1, true), volMat, x, 8 + h / 2, z);
                add(root, new THREE.CircleGeometry(6.8, 16), glow(0xff6a00), x, top - 0.4, z).rotation.x = -Math.PI / 2;
                add(root, new THREE.TorusGeometry(7, 0.9, 6, 16), glow(0xff3300), x, top, z).rotation.x = Math.PI / 2;
                // Rios de lava na encosta voltada ao centro
                const dir = Math.atan2(-x, -z);
                for (const off of [-0.5, 0.15, 0.7]) {
                    const a = dir + off;
                    const p0 = new THREE.Vector3(x + Math.sin(a) * 7.3, top, z + Math.cos(a) * 7.3);
                    const p1 = new THREE.Vector3(x + Math.sin(a) * 27.3, 8, z + Math.cos(a) * 27.3);
                    add(root, new THREE.TubeGeometry(new THREE.LineCurve3(p0, p1), 1, 0.9, 5), glow(0xff4a00), 0, 0, 0);
                }
                for (let i = 0; i < 7; i++) {
                    const s = add(root, new THREE.SphereGeometry(4, 7, 6), glow(0x2b2222, 0.55), x, top, z);
                    this._smoke.push({ m: s, x, z, top, t: i / 7 });
                }
                for (let i = 0; i < 5; i++) {
                    const b = add(root, new THREE.DodecahedronGeometry(1, 0), glow(0xffa000), x, top, z);
                    this._bombs.push({ m: b, x, z, top, t: Math.random(), vx: rnd(-18, 18), vz: rnd(-18, 18), up: rnd(18, 32) });
                }
            }

            // Covil: caverna ao norte com arco gigante, pilares e estalactites
            const cave = makeCaveMouth(15);
            cave.position.set(0, 2, -34);
            root.add(cave);
            for (let x = -18; x <= 18; x += 4) {
                if (Math.abs(x) > 8) this._solidRock(x, -34, 2.6);
                add(root, new THREE.DodecahedronGeometry(rnd(5, 7), 0), this._rockMat, x, rnd(3, 10), -41);
            }
            this.colliders.push({ x: -5, z: -37, radius: 5 }, { x: 5, z: -37, radius: 5 });
            for (let i = 0; i < 14; i++) {
                const a = Math.PI * (0.65 + 0.7 * (i / 13));
                this._solidRock(Math.sin(a) * rnd(32, 37), Math.cos(a) * rnd(32, 37), rnd(1.5, 3));
            }

            // Tesouro do dragão
            const gold = new THREE.MeshStandardMaterial({ color: 0xf2b824, metalness: 0.7, roughness: 0.3, emissive: 0x5a3b00 });
            const coin = new THREE.CylinderGeometry(0.35, 0.35, 0.1, 8);
            for (let i = 0; i < 110; i++) {
                const a = rnd(0, 6.28), r = Math.sqrt(Math.random()) * 5;
                add(root, coin, gold, Math.sin(a) * r, 2.1 + (5 - r) * 0.18 * Math.random(), -25 + Math.cos(a) * r * 0.6)
                    .rotation.set(rnd(-0.5, 0.5), 0, rnd(-0.5, 0.5));
            }
            [[-7, -26], [7, -26]].forEach(([x, z], i) => this._addChest(x, z, 'dragon_chest_' + i));

            // Fogueiras e rochas espalhadas
            for (const [x, z] of [[-14, 16], [14, 16], [-17, -12], [17, -12], [-7, 54], [7, 54]]) {
                const y = this.getTerrainHeight(x, z);
                add(root, new THREE.CylinderGeometry(0.9, 0.6, 1.2, 8), this._rockMat, x, y + 0.6, z);
                const f = makeFlame(1); f.position.set(x, y + 1.1, z);
                root.add(f); this._flames.push(f);
                this.colliders.push({ x, z, radius: 0.9 });
            }
            for (let i = 0; i < 45; i++) {
                const a = rnd(0, 6.28), r = rnd(30, 69), x = Math.sin(a) * r, z = Math.cos(a) * r;
                if (Math.abs(x) < 8 && z > 0) continue; // caminho livre
                this._solidRock(x, z, rnd(0.7, 2.4));
            }

            // Muralha com portão sul (mesmo construtor dos portões da vila)
            const proto = global.WorldMap.prototype;
            for (const k of ['_createOldBrickTexture', '_createWoodPlankTexture', '_addGateSign']) this[k] = proto[k];
            this._groups = [];
            await proto._buildPerimeterWalls.call(this);
            this._groups.forEach(g => root.add(g));

            // Brasas no ar
            const ep = new Float32Array(350 * 3);
            for (let i = 0; i < ep.length; i += 3) { ep[i] = rnd(-70, 70); ep[i + 1] = rnd(1, 25); ep[i + 2] = rnd(-70, 70); }
            const eg = new THREE.BufferGeometry();
            eg.setAttribute('position', new THREE.BufferAttribute(ep, 3));
            this._embers = new THREE.Points(eg, new THREE.PointsMaterial({ color: 0xff8a1f, size: 0.35, transparent: true, opacity: 0.9 }));
            root.add(this._embers);

            this._light = new THREE.PointLight(0xff5a1f, 1.4, 70);
            this._light.position.set(0, 12, -18);
            root.add(this._light);
            this.scene.add(root);
        }

        _addChest(x, z, id) {
            const c = new THREE.Group();
            const wood = rock(0x6b3a17), gold = rock(0xd4a12a);
            add(c, new THREE.BoxGeometry(1.7, 0.9, 1.1), wood, 0, 0.5, 0);
            add(c, new THREE.BoxGeometry(0.3, 0.35, 0.1), gold, 0, 0.75, 0.58);
            ChestInterior.add(c, { w: 1.7, d: 1.1, topY: 0.95, s: 1 });
            const lidPivot = new THREE.Group();
            lidPivot.position.set(0, 0.95, -0.55);
            add(lidPivot, new THREE.BoxGeometry(1.75, 0.25, 1.15), gold, 0, 0.1, 0.55);
            c.add(lidPivot);
            c.position.set(x, this.getTerrainHeight(x, z), z);
            c.userData = { id, type: 'chest', opened: false, lidPivot };
            this.root.add(c);
            this.chests.push(c);
            this.colliders.push({ x, z, radius: 1.2 });
        }

        update(time) {
            const dt = Math.min(0.05, time - (this._t || time));
            this._t = time;
            this._flames.forEach((f, i) => {
                const s = f.userData.s;
                f.scale.set(s, s * (1 + Math.sin(time * 9 + i * 2) * 0.2), s);
                f.rotation.y = time * 2 + i;
            });
            for (const s of this._smoke) {
                s.t = (s.t + dt * 0.09) % 1;
                s.m.position.set(s.x + s.t * 12, s.top + s.t * 34, s.z);
                s.m.scale.setScalar(0.6 + s.t * 2.2);
                s.m.material.opacity = 0.6 * (1 - s.t);
            }
            for (const b of this._bombs) {
                b.t = (b.t + dt * 0.28) % 1;
                b.m.position.set(b.x + b.vx * b.t, b.top + b.up * 4 * b.t * (1 - b.t) - 10 * b.t, b.z + b.vz * b.t);
            }
            const p = this._embers.geometry.attributes.position;
            for (let i = 0; i < p.count; i++) {
                let y = p.getY(i) + dt * (1.5 + (i % 5) * 0.4);
                if (y > 26) y = 1;
                p.setY(i, y);
            }
            p.needsUpdate = true;
            this._lavaMat.color.setHSL(0.055 + Math.sin(time * 1.7) * 0.012, 1, 0.5);
            this._light.intensity = 1.3 + Math.sin(time * 7) * 0.2;
        }

        dispose() {
            this.scene.remove(this.root);
            disposeTree(this.root);
            this.colliders.length = 0;
            this.chests.length = 0;
        }
    }

    // ---------------- Transições e atmosfera ----------------
    const DragonCave = {
        async enter(game) {
            if (game._mapTransitioning) return;
            game._mapTransitioning = true;
            game.isPaused = true;
            game.showToast('Entrando na Caverna do Dragão...', 'red');
            try {
                for (const key of ['blacksmithShop', 'npcShopManager', 'npcManager', 'enemyManager']) {
                    if (game[key]) { game[key].dispose(); game[key] = null; }
                }
                game.npcs = []; game.elder = null;
                if (game.golemManager) game.golemManager.dispose();
                game.world.dispose();

                const world = new WorldMapDragon(game.scene);
                await world.build();
                game.world = world;
                game.player.world = world;
                if (game.golemManager) game.golemManager.world = world;
                game.mapId = 5;

                const s = world.spawnPoint;
                game.player.position.set(s.x, world.getTerrainHeight(s.x, s.z), s.z);
                game.player.velocity.set(0, 0, 0);
                game.player.group.position.copy(game.player.position);
                game.orbitCam.yaw = 0; // câmera atrás do jogador, olhando para o norte

                // Usa o slot banditManager: espada, magias e golem já atacam essa lista
                game.banditManager = new global.DragonManager(game);
                game.showToast('O dragão dorme no covil ao norte. Cuidado com a lava!', 'red');
            } catch (err) {
                console.error('[DragonCave]', err);
                game.showToast('Erro ao carregar a caverna', 'red');
            }
            game.isPaused = false;
            game._mapTransitioning = false;
        },

        async leave(game) {
            if (game._mapTransitioning) return;
            if (game.golemManager) game.golemManager.dispose();
            await game.transitionToMap1(); // descarta dragão e mundo, recria a vila
            if (game.golemManager) game.golemManager.world = game.world;
            game.placePlayerAtSpawn(1, { from: 'cave' }); // dentro do portão oeste
        },

        /** Céu vermelho na caverna; restaura as cores das luzes fora dela */
        atmosphere(game) {
            const inside = game.mapId === 5;
            game.sunLight.color.setHex(inside ? 0xff9a66 : 0xfff5e6);
            game.ambientLight.color.setHex(inside ? 0xffb090 : 0xffffff);
            if (!inside) return false;
            game.sunLight.position.set(30, 80, 50);
            game.sunLight.intensity = 0.75;
            game.ambientLight.intensity = 0.55;
            game.moonLight.intensity = 0;
            game.scene.fog.color.setHex(0x6e2410);
            game.scene.fog.density = 0.0048;
            game.scene.background.setHex(0x6e2410);
            if (game.sunMesh) game.sunMesh.visible = false;
            if (game.cloudGroup) game.cloudGroup.visible = false;
            return true;
        }
    };

    global.WorldMapDragon = WorldMapDragon;
    global.DragonCave = DragonCave;
})(window);
