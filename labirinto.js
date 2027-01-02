/**
 * labirinto.js — Labirinto dos Monstros (mapId 6)
 *
 * Labirinto de pedra gerado a cada entrada (backtracker/DFS), com muitos monstros
 * e vários baús escondidos nos becos sem saída. Entrada: arco na Vale Selvagem.
 * Saída: portal no ponto de partida do labirinto.
 *
 * Uso (index.html / mapa2.js):
 *   Labirinto.enter(game)   → cria o labirinto e reposiciona o jogador
 *   Labirinto.leave(game)   → volta à Vale Selvagem, na entrada
 *   LABIRINTO_ENTRANCE      → posição do arco de entrada na Vale
 */
(function (global) {
    'use strict';

    const N = 11;          // células por lado (ímpar no grid: 2N+1)
    const G = 2 * N + 1;   // tamanho do grid (paredes + células)
    const U = 3.0;         // tamanho de um bloco do grid (m)
    const WALL_H = 3.4;    // altura das paredes (m)
    const MONSTERS = 22;   // número de monstros
    const CHESTS = 9;      // número de baús

    const LABIRINTO_ENTRANCE = { x: 80, z: 30 };
    global.LABIRINTO_ENTRANCE = LABIRINTO_ENTRANCE;

    /** Coordenadas do grid → mundo (labirinto centrado na origem). */
    const toWorld = (gx, gz) => ({ x: (gx - (G - 1) / 2) * U, z: (gz - (G - 1) / 2) * U });

    /** Gera o grid: true = parede. Backtracker iterativo (labirinto perfeito). */
    function generateGrid() {
        const grid = [];
        for (let y = 0; y < G; y++) grid.push(new Array(G).fill(true));
        const stack = [[1, 1]];
        grid[1][1] = false;
        const dirs = [[2, 0], [-2, 0], [0, 2], [0, -2]];
        while (stack.length) {
            const [x, y] = stack[stack.length - 1];
            const opts = [];
            for (const [dx, dy] of dirs) {
                const nx = x + dx, ny = y + dy;
                if (nx > 0 && ny > 0 && nx < G - 1 && ny < G - 1 && grid[ny][nx]) opts.push([dx, dy]);
            }
            if (!opts.length) { stack.pop(); continue; }
            const [dx, dy] = opts[Math.floor(Math.random() * opts.length)];
            grid[y + dy / 2][x + dx / 2] = false;
            grid[y + dy][x + dx] = false;
            stack.push([x + dx, y + dy]);
        }
        // Sala do chefe: 5x5 aberta no canto do fundo (sem baús nem monstros comuns)
        for (let gz = G - 6; gz <= G - 2; gz++) {
            for (let gx = G - 6; gx <= G - 2; gx++) grid[gz][gx] = false;
        }
        return grid;
    }

    /** Verdadeiro para células dentro da sala do chefe. */
    function inBossRoom(gx, gz) {
        return gx >= G - 6 && gz >= G - 6;
    }

    /** Número de passagens abertas ao redor de uma célula (só células ímpares). */
    function openNeighbors(grid, x, y) {
        let n = 0;
        if (!grid[y - 1][x]) n++;
        if (!grid[y + 1][x]) n++;
        if (!grid[y][x - 1]) n++;
        if (!grid[y][x + 1]) n++;
        return n;
    }

    /** Textura procedural de pedra escura (paredes e piso). */
    function makeStoneTex(repeatX, repeatY) {
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const g = c.getContext('2d');
        let seed = 77;
        const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        g.fillStyle = '#17150f';
        g.fillRect(0, 0, 256, 256);
        let y = 0;
        while (y < 256) {
            const h = 30 + r() * 20;
            let x = -r() * 60;
            while (x < 256) {
                const w = 44 + r() * 60;
                const v = Math.floor(r() * 18) - 9;
                g.fillStyle = `rgb(${58 + v},${56 + v},${50 + v})`;
                g.fillRect(x + 2, y + 2, w - 4, h - 4);
                g.fillStyle = 'rgba(0,0,0,0.25)';
                g.fillRect(x + 2, y + h - 6, w - 4, 4);
                x += w;
            }
            y += h;
        }
        for (let i = 0; i < 60; i++) {
            g.fillStyle = r() < 0.7 ? 'rgba(90,110,70,0.25)' : 'rgba(0,0,0,0.25)';
            g.beginPath();
            g.arc(r() * 256, r() * 256, 2 + r() * 7, 0, Math.PI * 2);
            g.fill();
        }
        const t = new THREE.CanvasTexture(c);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(repeatX, repeatY);
        t.anisotropy = 4;
        return t;
    }

    /** Baú de madeira com tampa articulada (mesmo contrato do mapa3/index). */
    function makeChest(scene) {
        const group = new THREE.Group();
        const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.9, metalness: 0 });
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
        ChestInterior.add(group, { w: 1.1, d: 0.75, topY: 0.7, s: 1 });
            const lidPivot = new THREE.Group();
        lidPivot.position.set(0, 0.7, -0.375);
        group.add(lidPivot);
        const lid = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.25, 0.75), wood);
        lid.position.set(0, 0.125, 0.375);
        lid.castShadow = true;
        lidPivot.add(lid);
        const lock = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.06), iron);
        lock.position.set(0, 0.0, 0.79);
        group.add(lock);
        group.userData = { opened: false, lidPivot };
        scene.add(group);
        return group;
    }

    /** Arco de pedra com disco vermelho pulsante: portal para o Reino Demoníaco. */
    function makeGatePortal(scene, x, z) {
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
            new THREE.MeshBasicMaterial({ color: 0xdc2626, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
        );
        swirl.position.set(0, 2.3, 0);
        g.add(swirl);
        scene.add(g);
        return { group: g, swirl };
    }

    class WorldLabirinto {
        constructor(scene) {
            this.scene = scene;
            this.colliders = [];
            this.chests = [];
            this.collectibles = [];
            this.cfg = { waterLevel: -10, gateAngle: 0, gateHalfAngle: 0, gateWidth: 0 };
            this._groups = [];
            this._meshes = [];
            this._dungeonPts = [];
            this.spawnPoint = null;
            this.monsterSpawns = [];
        }

        /** Piso plano na altura 0. */
        getTerrainHeight() { return 0; }

        /**
         * Empurra um corpo (inimigo) para fora das paredes e baús.
         * Trata colisores em caixa (paredes: halfW/halfD) e em círculo (baús: radius).
         */
        resolveRadius(x, z, bodyR = 0.6) {
            for (let pass = 0; pass < 2; pass++) {
                for (const c of this.colliders) {
                    if (c.halfW !== undefined) {
                        // Caixa expandida pelo raio do corpo: empurra pelo eixo de menor penetração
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
            const grid = generateGrid();
            const wallMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: makeStoneTex(1, 1), roughness: 0.95, metalness: 0 });

            // Paredes: um bloco instanciado por célula de parede (rápido de desenhar)
            const walls = [];
            for (let gz = 0; gz < G; gz++) {
                for (let gx = 0; gx < G; gx++) {
                    if (grid[gz][gx]) walls.push({ gx, gz });
                }
            }
            const wallGeo = new THREE.BoxGeometry(U, WALL_H, U);
            const inst = new THREE.InstancedMesh(wallGeo, wallMat, walls.length);
            inst.castShadow = true;
            inst.receiveShadow = true;
            const dummy = new THREE.Object3D();
            walls.forEach((w, i) => {
                const p = toWorld(w.gx, w.gz);
                dummy.position.set(p.x, WALL_H / 2, p.z);
                dummy.rotation.set(0, 0, 0);
                dummy.updateMatrix();
                inst.setMatrixAt(i, dummy.matrix);
                this.colliders.push({ x: p.x, z: p.z, halfW: U / 2, halfD: U / 2, type: 'lab_wall' });
            });
            inst.instanceMatrix.needsUpdate = true;
            this.scene.add(inst);
            this._meshes.push(inst);

            // Piso de pedra cobrindo o labirinto inteiro
            const floorTex = makeStoneTex(G * 0.6, G * 0.6);
            const floor = new THREE.Mesh(
                new THREE.PlaneGeometry(G * U, G * U),
                new THREE.MeshStandardMaterial({ color: 0x8a8478, map: floorTex, roughness: 0.97, metalness: 0 })
            );
            floor.rotation.x = -Math.PI / 2;
            floor.receiveShadow = true;
            this.scene.add(floor);
            this._meshes.push(floor);

            // Células abertas (para spawns e baús)
            const cells = [];
            for (let gz = 1; gz < G - 1; gz += 2) {
                for (let gx = 1; gx < G - 1; gx += 2) {
                    if (!grid[gz][gx]) cells.push({ gx, gz, dead: openNeighbors(grid, gx, gz) === 1 });
                }
            }
            const start = cells.find(c => c.gx === 1 && c.gz === 1);
            const spawn = toWorld(1, 1);
            this.spawnPoint = { x: spawn.x, z: spawn.z };
            this.bossSpot = toWorld(G - 4, G - 4);

            // Baús: preferem becos sem saída, longe do início
            const far = cells.filter(c => (c.gx - 1) + (c.gz - 1) >= 8 && !inBossRoom(c.gx, c.gz));
            const deadEnds = far.filter(c => c.dead);
            const pickChest = [];
            const shuffled = (arr) => arr.slice().sort(() => Math.random() - 0.5);
            for (const c of shuffled(deadEnds)) {
                if (pickChest.length >= CHESTS) break;
                pickChest.push(c);
            }
            for (const c of shuffled(far)) {
                if (pickChest.length >= CHESTS) break;
                if (!pickChest.includes(c)) pickChest.push(c);
            }
            pickChest.forEach((c, i) => {
                const p = toWorld(c.gx, c.gz);
                const ch = makeChest(this.scene);
                ch.position.set(p.x, 0, p.z);
                ch.rotation.y = Math.random() * Math.PI * 2;
                ch.name = 'lab_chest_' + i;
                this.chests.push(ch);
                this._groups.push(ch);
                this.colliders.push({ x: p.x, z: p.z, radius: 0.6, type: 'lab_chest' });
            });

            // Monstros: espalhados pelo labirinto, mais fortes quanto mais longe do início
            const used = new Set(pickChest.map(c => c.gx + ',' + c.gz));
            const monsterCells = shuffled(far).filter(c => !used.has(c.gx + ',' + c.gz));
            const kinds = ['goblin', 'skeleton', 'wolf', 'spider', 'shadow', 'orc', 'troll'];
            for (let i = 0; i < Math.min(MONSTERS, monsterCells.length); i++) {
                const c = monsterCells[i];
                const p = toWorld(c.gx, c.gz);
                // Trolls ficam só nos 3 últimos (mais distantes)
                let type = kinds[i % (kinds.length - 1)];
                if (i >= MONSTERS - 3) type = 'troll';
                this.monsterSpawns.push({ x: p.x + (Math.random() - 0.5), z: p.z + (Math.random() - 0.5), type });
            }

            // Brilho de tocha em algumas paredes (atmosfera, sem luzes extras)
            const torchTex = (() => {
                const c = document.createElement('canvas');
                c.width = c.height = 64;
                const g = c.getContext('2d');
                const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
                gr.addColorStop(0, 'rgba(255,160,70,0.9)');
                gr.addColorStop(1, 'rgba(255,120,40,0)');
                g.fillStyle = gr;
                g.fillRect(0, 0, 64, 64);
                return new THREE.CanvasTexture(c);
            })();
            const torchMat = new THREE.SpriteMaterial({ map: torchTex, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
            for (let i = 0; i < 14; i++) {
                const c = cells[Math.floor(Math.random() * cells.length)];
                const p = toWorld(c.gx, c.gz);
                const s = new THREE.Sprite(torchMat);
                s.scale.set(2.4, 2.4, 1);
                s.position.set(p.x, 2.2, p.z);
                this.scene.add(s);
                this._groups.push(s);
            }

            // Portal de saída no ponto de partida
            const ring = new THREE.Mesh(
                new THREE.RingGeometry(1.1, 1.6, 32),
                new THREE.MeshBasicMaterial({ color: 0x7c3aed, transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
            );
            ring.rotation.x = -Math.PI / 2;
            ring.position.set(spawn.x, 0.05, spawn.z);
            this.scene.add(ring);
            this._groups.push(ring);
            this._dungeonPts.push({
                kind: 'exit', x: spawn.x, z: spawn.z, y: 0, radius: 2.2,
                label: 'Sair do labirinto',
                run: (g) => Labirinto.leave(g)
            });

            // Portal para o Reino Demoníaco, na sala do fundo (onde ficava o chefe)
            const bs = this.bossSpot;
            const gate = makeGatePortal(this.scene, bs.x, bs.z);
            this._groups.push(gate.group);
            this._realmSwirl = gate.swirl;
            this.colliders.push({ x: bs.x - 1.7, z: bs.z, halfW: 0.6, halfD: 0.6, type: 'lab_gate' });
            this.colliders.push({ x: bs.x + 1.7, z: bs.z, halfW: 0.6, halfD: 0.6, type: 'lab_gate' });
            this._dungeonPts.push({
                kind: 'realm', x: bs.x, z: bs.z + 2.4, y: 0, radius: 2.6,
                label: 'Atravessar o Portal Demoníaco',
                run: (g) => ReinoDemoniaco.enter(g)
            });

            this._built = true;
        }

        /** Ponto de interação mais próximo (mesmo contrato do covil). */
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
    const Labirinto = {
        async enter(game) {
            if (game._mapTransitioning) return;
            game._mapTransitioning = true;
            game.isPaused = true;
            game.showToast('Entrando no Labirinto dos Monstros...', 'red');
            try {
                for (const key of ['blacksmithShop', 'npcShopManager', 'npcManager', 'enemyManager', 'banditManager', 'reiDemonio']) {
                    if (game[key] && typeof game[key].dispose === 'function') game[key].dispose();
                    game[key] = null;
                }
                game.npcs = [];
                game.elder = null;
                if (game.world && typeof game.world.dispose === 'function') game.world.dispose();
                if (typeof game._sweepSceneForNewMap === 'function') game._sweepSceneForNewMap();

                const world = new WorldLabirinto(game.scene);
                await world.build();
                game.world = world;
                game.player.world = world;
                game.mapId = 6;

                const s = world.spawnPoint;
                game.player.position.set(s.x, world.getTerrainHeight(s.x, s.z), s.z);
                game.player.velocity.set(0, 0, 0);
                game.player.group.position.copy(game.player.position);
                if (game.orbitCam) game.orbitCam.yaw = 0;

                // Monstros do labirinto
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

                game.scene.fog = new THREE.FogExp2(0x1c2a22, 0.02);
                game.scene.background = new THREE.Color(0x1c2a22);

                game.showToast(`Labirinto dos Monstros — ${world.monsterSpawns.length} monstros e ${world.chests.length} baús. Ache a saída no início!`, 'red');
            } catch (err) {
                console.error('[Labirinto]', err);
                game.showToast('Erro ao carregar o labirinto', 'red');
            }
            game.isPaused = false;
            game._mapTransitioning = false;
        },

        /** Escuridão úmida dentro do labirinto; devolve false fora dele (ciclo normal). */
        atmosphere(game) {
            if (game.mapId !== 6) return false;
            // Penumbra, mas com visão: luz ambiente e uma luz fraca de "lua" para ver as paredes
            game.sunLight.intensity = 0.35;
            game.ambientLight.intensity = 0.9;
            game.moonLight.intensity = 0.4;
            game.sunLight.color.setHex(0xc8dcc8);
            game.ambientLight.color.setHex(0xb8d0bc);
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
            const e = LABIRINTO_ENTRANCE;
            if (game.world && game.player) {
                const h = game.world.getTerrainHeight(e.x + 3, e.z + 3);
                game.player.position.set(e.x + 3, h, e.z + 3);
                game.player.velocity.set(0, 0, 0);
                game.player.group.position.copy(game.player.position);
            }
        }
    };

    global.WorldLabirinto = WorldLabirinto;
    global.Labirinto = Labirinto;
})(typeof window !== 'undefined' ? window : globalThis);
