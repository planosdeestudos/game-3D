/**
 * chest_interior.js — Interior visível dos baús.
 *
 * Os corpos dos baús são blocos sólidos; ao abrir a tampa só se via a face de cima.
 * Este módulo escava visualmente o compartimento: fundo escuro, paredes internas
 * e algumas moedas de ouro, todos acima do topo do corpo (a tampa fecha por cima).
 *
 * Uso: ChestInterior.add(grupoDoBau, { w, d, topY, s })
 *   w, d  = largura e profundidade externas do corpo
 *   topY  = altura do topo do corpo (onde a tampa pivota)
 *   s     = escala do baú
 */
(function (global) {
    'use strict';

    function add(group, opts) {
        const w = opts.w, d = opts.d, topY = opts.topY, s = opts.s || 1;
        const t = 0.07 * s;               // espessura das paredes internas
        const wallH = 0.18 * s;           // não ultrapassa a tampa quando fechada
        const y0 = topY + 0.004 * s;      // fundo logo acima do topo do corpo

        const inner = new THREE.MeshStandardMaterial({ color: 0x1e0f07, roughness: 1, metalness: 0 });
        const wallMat = new THREE.MeshStandardMaterial({ color: 0x3b2414, roughness: 0.95, metalness: 0 });
        const coinMat = new THREE.MeshStandardMaterial({ color: 0xd4a017, roughness: 0.35, metalness: 0.6, emissive: 0x2a1a00, emissiveIntensity: 0.3 });

        // Fundo do compartimento (escuro, dentro das paredes)
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(w - 2 * t, d - 2 * t), inner);
        floor.rotation.x = -Math.PI / 2;
        floor.position.set(0, y0, 0);
        floor.receiveShadow = true;
        group.add(floor);

        // Paredes internas (quatro lados, encostadas na borda do corpo)
        const addWall = (gw, gd, x, z) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(gw, wallH, gd), wallMat);
            m.position.set(x, y0 + wallH / 2, z);
            m.castShadow = true;
            group.add(m);
        };
        addWall(w, t, 0, d / 2 - t / 2);
        addWall(w, t, 0, -d / 2 + t / 2);
        addWall(t, d - 2 * t, w / 2 - t / 2, 0);
        addWall(t, d - 2 * t, -w / 2 + t / 2, 0);

        // Moedas de ouro espalhadas no fundo (posições fixas, sem aleatoriedade)
        const coinGeo = new THREE.CylinderGeometry(0.07 * s, 0.07 * s, 0.025 * s, 10);
        const spots = [[-0.35, -0.15], [0.1, -0.22], [0.38, 0.05], [-0.18, 0.18], [0.18, 0.2], [-0.45, 0.25], [0.05, 0.02]];
        for (const [px, pz] of spots) {
            const coin = new THREE.Mesh(coinGeo, coinMat);
            coin.position.set(px * w * 0.5, y0 + 0.014 * s, pz * d * 0.5);
            coin.rotation.x = 0.08 * ((px * 7) % 1);
            group.add(coin);
        }
    }

    global.ChestInterior = { add };
})(typeof window !== 'undefined' ? window : globalThis);
