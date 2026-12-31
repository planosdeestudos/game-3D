/**
 * reino_demoniaco.js — Reino Demoníaco (mapId 7)
 *
 * Mundo de pedra vulcânica sob céu vermelho, com poças de lava, pilares de basalto
 * e o trono do Rei Demônio no centro. Entrada: portal na sala do chefe do Labirinto.
 * Saída: portal perto da entrada, que volta à Vale Selvagem.
 *
 * Depende de: THREE, EnemyManager (inimigos.js), ReiDemonioManager (rei_demonio.js),
 *             Labirinto / LABIRINTO_ENTRANCE (labirinto.js).
 */
(function (global) {
    'use strict';

    const ARENA_R = 60;                       // raio da arena (parede de basalto ao redor)
    const SPAWN = { x: 0, z: 56 };            // chegada do portal (sul)
    const THRONE = { x: 0, z: -6 };           // trono (fundo da arena)
    const KING_HOME = { x: 0, z: 2 };         // o Rei fica entre o trono e a chegada

    global.REINO_DEMONIACO_SPAWN = SPAWN;
    // Portão na Vale Selvagem que leva direto ao reino (e é o ponto de volta)
    const VALE_GATE = { x: 60, z: 0 };
    global.REINO_VALE_GATE = VALE_GATE;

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
            this.throneSpot = { x: KING_HOME.x, z: KING_HOME.z };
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

        update() {}

        async build() {
            // Chão de basalto
            const groundTex = makeTex(256, drawBasalt, [30, 30]);
            const ground = new THREE.Mesh(
                new THREE.PlaneGeometry(ARENA_R * 2.6, ARENA_R * 2.6),
                new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.96, metalness: 0.02 })
            );
            ground.rotation.x = -Math.PI / 2;
            ground.receiveShadow = true;
            this.scene.add(ground);
            this._meshes.push(ground);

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
            const lavaMat = new THREE.MeshBasicMaterial({ color: 0xff6a1a });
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

            // Trono (base, assento e encosto) com colisão
            const throneMat = new THREE.MeshStandardMaterial({ map: wallTex, color: 0x3a1c1a, roughness: 0.7, metalness: 0.2 });
            const thr = new THREE.Group();
            thr.position.set(THRONE.x, 0, THRONE.z);
            const base = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 1.2, 24), throneMat);
            base.position.y = 0.6;
            base.castShadow = true;
            thr.add(base);
            const seat = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.4, 2.2), throneMat);
            seat.position.set(0, 1.9, 0);
            thr.add(seat);
            const back = new THREE.Mesh(new THREE.BoxGeometry(3.0, 6.5, 0.7), throneMat);
            back.position.set(0, 4.6, -1.0);
            back.castShadow = true;
            thr.add(back);
            // Espinhos no encosto
            for (const sx of [-1.2, 0, 1.2]) {
                const spike = new THREE.Mesh(new THREE.ConeGeometry(0.22, 2.0, 8), throneMat);
                spike.position.set(sx, 8.4 + (sx === 0 ? 0.6 : 0), -1.0);
                thr.add(spike);
            }
            this.scene.add(thr);
            this._groups.push(thr);
            this.colliders.push({ x: THRONE.x, z: THRONE.z, radius: 3.4, type: 'realm_throne' });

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
                if (typeof ReiDemonioManager !== 'undefined') {
                    game.reiDemonio = new ReiDemonioManager(game.scene, world, game.player, {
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

                game.scene.fog = new THREE.FogExp2(0x2a0808, 0.011);
                game.scene.background = new THREE.Color(0x1a0505);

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
            game.sunLight.intensity = 0.3;
            game.sunLight.color.setHex(0xff8a5a);
            game.ambientLight.intensity = 0.55;
            game.ambientLight.color.setHex(0xff9a7a);
            game.moonLight.intensity = 0.25;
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
            await game.transitionToMap2();
            game.sunLight.color.setHex(0xfff5e6);
            game.ambientLight.color.setHex(0xffffff);
            const e = VALE_GATE;
            if (game.world && game.player) {
                const h = game.world.getTerrainHeight(e.x + 3, e.z + 3);
                game.player.position.set(e.x + 3, h, e.z + 3);
                game.player.velocity.set(0, 0, 0);
                game.player.group.position.copy(game.player.position);
            }
        }
    };

    global.WorldReinoDemoniaco = WorldReinoDemoniaco;
    global.ReinoDemoniaco = ReinoDemoniaco;
})(typeof window !== 'undefined' ? window : globalThis);
