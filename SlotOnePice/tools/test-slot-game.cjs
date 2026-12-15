/* Run with Node. Uses the installed Creator TypeScript compiler, no npm download. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('C:/ProgramData/cocos/editors/Creator/3.8.8/resources/app.asar.unpacked/node_modules/typescript');
const root = path.resolve(__dirname, '..');
const cache = new Map();
function load(file) {
    file = path.resolve(file);
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} }; cache.set(file, module);
    const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 },
    }).outputText;
    new Function('require', 'module', 'exports', source)(
        spec => load(path.resolve(path.dirname(file), spec + '.ts')), module, module.exports);
    return module.exports;
}
const rules = load(path.join(root, 'assets/SlotModule/SlotRules.ts'));
const { SlotMachine } = load(path.join(root, 'assets/SlotModule/SlotMachine.ts'));
// 第 1、2 輪沒有共同圖騰：相鄰連線規則下這個盤面不中獎。
const neutral = () => [['Symbol01','Symbol02','Symbol01','Symbol02'],
    ['Symbol03','Symbol04','Symbol03','Symbol04'], ['Symbol01','Symbol02','Symbol03','Symbol04']];
let checks = 0;
function check(name, fn) { fn(); checks++; console.log('PASS ' + name); }
check('left Symbol05 majority attacks right M1 once', () => {
    const board = neutral(); board[0][0] = board[1][1] = 'Symbol05'; board[2][3] = 'M1';
    const r = rules.resolveSpin(board, { player: 3, opponent: 3 }, 10, 1);
    assert.deepEqual(r.counts, { player: 2, opponent: 1 });
    assert.deepEqual(r.attacks, [{ attacker: 'player', target: 'opponent', outcome: 'hit' }]);
    assert.deepEqual(r.healthAfter, { player: 3, opponent: 2 });
});
check('right M1 majority attacks left Symbol05 once', () => {
    const board = neutral(); board[0][0] = board[1][1] = board[2][2] = 'M1';
    assert.deepEqual(rules.resolveSpin(board, { player: 3, opponent: 3 }, 10, 1).healthAfter,
        { player: 2, opponent: 3 });
});
check('guard blocks either side without HP loss, KO, forced symbols or Wild conversion', () => {
    for (const attacker of ['player', 'opponent']) {
        const target = attacker === 'player' ? 'opponent' : 'player';
        const board = neutral(); board[0][0] = rules.FIGHTER_SYMBOL[attacker];
        const health = {player:1, opponent:1};
        const r = rules.resolveSpin(board, health, 10, 3, {defending:[target]});
        assert.deepEqual(r.attacks, [{attacker, target, outcome:'blocked'}]);
        assert.deepEqual(r.healthAfter, health); assert.deepEqual(r.hits, []);
        assert.deepEqual(r.defeated, []); assert.deepEqual(r.transformations, []);
        assert.deepEqual(r.guaranteedRows, {}); assert.deepEqual(r.landedBoard, board);
        assert.deepEqual(r.board, board); assert.equal(r.win, 0);
    }
});
check('defending attacker does not prevent target damage; ties cannot trigger guards or damage', () => {
    const board = neutral(); board[0][0] = 'Symbol05';
    const r = rules.resolveSpin(board, {player:3,opponent:3}, 10, 1, {defending:['player']});
    assert.equal(r.attacks[0].outcome, 'hit'); assert.equal(r.healthAfter.opponent, 2);
    board[1][1] = 'M1';
    const tied = rules.resolveSpin(board, {player:1,opponent:1}, 10, 1, {defending:['player','opponent']});
    assert.deepEqual(tied.attacks, []); assert.deepEqual(tied.healthAfter, {player:1,opponent:1});
});
check('blocked round settles unchanged HP, and cannot suppress ordinary slot prizes', () => {
    const machine = new SlotMachine(); const board = neutral();
    board[0][0] = board[1][0] = board[2][0] = 'M2'; board[0][1] = 'Symbol05';
    const blocked = machine.beginSpin(board, {defending:['opponent']});
    assert.equal(blocked.attacks[0].outcome, 'blocked'); assert.equal(blocked.win, 16);
    const snapshot = machine.snapshot(); snapshot.pending.attacks[0].outcome = 'hit';
    assert.equal(machine.snapshot().pending.attacks[0].outcome, 'blocked');
    machine.settleSpin(blocked.id);
    assert.deepEqual(machine.snapshot().health, {player:3,opponent:3});
    assert.equal(machine.snapshot().credits, 1006);
});
check('guarding at one HP survives; only the following unblocked hit guarantees a Wild win', () => {
    for (const attacker of ['player', 'opponent']) {
        const machine = new SlotMachine(1000, 10, Math.random, 0); const board = neutral();
        const target = attacker === 'player' ? 'opponent' : 'player';
        board[0][0] = rules.FIGHTER_SYMBOL[attacker];
        for (let i = 0; i < 2; i++) { const r = machine.beginSpin(board); machine.settleSpin(r.id); }
        const guard = machine.beginSpin(board, {defending:[target]}); machine.settleSpin(guard.id);
        assert.equal(machine.snapshot().health[target], 1);
        assert.deepEqual(guard.defeated, []); assert.deepEqual(guard.transformations, []);
        const hit = machine.beginSpin(board); machine.settleSpin(hit.id);
        assert.equal(hit.attacks[0].outcome, 'hit'); assert.equal(machine.snapshot().health[target], 0);
        assert.deepEqual(hit.defeated, [target]); assert(hit.transformations.length >= 3); assert(hit.win > 0);
    }
});
check('positive tie and zero tie both cause no attack', () => {
    for (const positive of [false, true]) {
        const board = neutral(); if (positive) { board[0][0] = 'M1'; board[1][0] = 'Symbol05'; }
        const r = rules.resolveSpin(board, { player: 1, opponent: 1 }, 10, 1);
        assert.deepEqual(r.attacks, []); assert.deepEqual(r.healthAfter, r.healthBefore);
        assert.deepEqual(r.transformations, []);
    }
});
check('victim absent in RNG still lands visibly, becomes Wild and wins at KO', () => {
    for (const attacker of ['player', 'opponent']) {
        const board = neutral(); board[0][0] = rules.FIGHTER_SYMBOL[attacker];
        const target = attacker === 'player' ? 'opponent' : 'player';
        const r = rules.resolveSpin(board, { player: 1, opponent: 1 }, 10, 3);
        assert.deepEqual(r.defeated, [target]);
        assert(r.counts[attacker] > r.counts[target]);
        assert(r.counts[target] >= 3);
        assert(r.transformations.length >= 3);
        for (const t of r.transformations) {
            assert.equal(r.landedBoard[t.reel][t.row], rules.FIGHTER_SYMBOL[target]);
            assert.equal(r.board[t.reel][t.row], 'WILD');
        }
        assert(r.win > 0);
    }
});
check('Wild substitution, scatter and exact award boundaries', () => {
    const board = neutral(); board[0][0] = 'M2'; board[1][0] = 'WILD'; board[2][0] = 'M2';
    const m2 = rules.evaluateBoard(board, 10).find(win => win.symbol === 'M2');
    assert.equal(m2.ways, 1); assert.equal(m2.amount, 16);
    board[0][1] = board[1][2] = board[2][3] = 'SCATTER';
    assert(rules.evaluateBoard(board, 10).some(win => win.kind === 'scatter' && win.amount === 20));
    assert.equal(rules.winTier(49, 10), 'normal'); assert.equal(rules.winTier(50, 10), 'big');
    assert.equal(rules.winTier(100, 10), 'mega'); assert.equal(rules.winTier(180, 10), 'super');
});
check('adjacent 1-2-3 reel connections: same/diagonal rows, Wild substitutes, WildFrontier odds', () => {
    const odds = { M1: 20, M2: 16, M3: 10, Symbol05: 10, Symbol04: 4, Symbol03: 4, Symbol02: 2, Symbol01: 2 };
    for (const [symbol, value] of Object.entries(odds)) assert.equal(rules.WAYS_ODDS[symbol], value);
    assert.equal(rules.ADJACENT_ROW_STEP, 1);
    // 斜對角也算相鄰：第 1 輪第 0 列 → 第 2 輪第 1 列 → 第 3 輪第 2 列，1 way = 10 × 10 ÷ 10 = 10。
    const diag = neutral(); diag[0][0] = 'M3'; diag[1][1] = 'M3'; diag[2][2] = 'M3';
    assert.deepEqual(rules.evaluateBoard(diag, 10).map(w => [w.symbol, w.ways, w.amount]), [['M3', 1, 10]]);
    // 差兩列以上不相鄰：第 1 輪第 0 列、第 2 輪第 3 列 → 斷線，即使第 3 輪有也不中獎。
    const far = neutral(); far[0][0] = 'M3'; far[1][3] = 'M3'; far[2][2] = 'M3';
    assert.deepEqual(rules.evaluateBoard(far, 10), []);
    // 路徑數：第 1 輪 0、2 列 M1；第 2 輪 1 列 WILD；第 3 輪 0、2 列 M1 → 2 × 1 × 2 = 4 ways = 80。
    // 第 3 輪第 3 列的 M1 只接得到第 2 輪第 2、3 列（不是 M1/WILD），不在路徑上、不進 cells。
    const many = neutral(); many[0][0] = many[0][2] = 'M1'; many[1][1] = 'WILD'; many[2][0] = many[2][2] = many[2][3] = 'M1';
    const m1 = rules.evaluateBoard(many, 10).find(w => w.symbol === 'M1');
    assert.equal(m1.ways, 4); assert.equal(m1.amount, 80);
    assert.deepEqual(m1.cells, [{reel:0,row:0},{reel:0,row:2},{reel:1,row:1},{reel:2,row:0},{reel:2,row:2}]);
    // 只出現在第 1、3 輪：第 2 輪斷線不中獎。
    const gap = neutral(); gap[0][0] = 'M1'; gap[2][0] = 'M1';
    assert.deepEqual(rules.evaluateBoard(gap, 10), []);
    // Wild 可當任何一般圖騰（包含角色圖騰），第 1 輪也可以是 Wild。
    for (const symbol of ['M1', 'M2', 'M3', 'Symbol01', 'Symbol02', 'Symbol03', 'Symbol04', 'Symbol05']) {
        const board = neutral(); board[0][3] = 'WILD'; board[1][3] = 'WILD'; board[2][3] = symbol;
        board[0][2] = board[1][2] = board[2][2] = 'SCATTER'; // 隔開鄰格，只留 WILD→WILD→symbol 這一條
        const win = rules.evaluateBoard(board, 10).find(w => w.symbol === symbol);
        assert.equal(win.ways, 1, symbol); assert.equal(win.amount, odds[symbol], symbol);
    }
    // 全 Wild 路徑由 WILD 支付，一般圖騰扣掉，不重複派彩：第 0、1 列 Wild/M2 → M2 路徑 2×2 相鄰 = 8，扣 1 = 7。
    const wild = neutral(); [0, 1, 2].forEach(reel => { wild[reel][0] = 'WILD'; wild[reel][1] = 'M2'; });
    const wins = rules.evaluateBoard(wild, 10);
    assert.deepEqual(wins.find(w => w.symbol === 'M2').ways, 7);
    assert.deepEqual(wins.find(w => w.symbol === 'WILD').ways, 1);
    // Scatter 不參與連線，也不能被 Wild 湊成 Scatter 獎。
    const sc = neutral(); sc[0][0] = 'SCATTER'; sc[1][0] = 'WILD'; sc[2][0] = 'SCATTER';
    assert(!rules.evaluateBoard(sc, 10).some(w => w.symbol === 'SCATTER'));
});
check('single transaction, stale settlement, cancellation and immutable snapshots', () => {
    const machine = new SlotMachine(1000, 10);
    const r = machine.beginSpin(neutral());
    assert.equal(machine.snapshot().credits, 990);
    assert.throws(() => machine.beginSpin()); assert.throws(() => machine.settleSpin(r.id + 1));
    r.win = 99999; r.counts.player = 999; r.attacks.push({attacker:'player',target:'opponent'});
    assert.notEqual(machine.snapshot().pending.win, 99999);
    assert.notEqual(machine.snapshot().pending.counts.player, 999);
    machine.cancelSpin(); machine.cancelSpin(); assert.equal(machine.snapshot().credits, 1000);
    const next = machine.beginSpin(neutral()); machine.settleSpin(next.id);
    assert.equal(machine.snapshot().credits, 990); assert.throws(() => machine.settleSpin(next.id));
    assert.throws(() => new SlotMachine(1, 10).beginSpin());
});
check('HP remains zero through settlement and resets at next spin', () => {
    const machine = new SlotMachine(1000, 10, Math.random, 0); const board = neutral(); board[0][0] = 'Symbol05';
    for (let i = 0; i < 3; i++) { const r = machine.beginSpin(board); machine.settleSpin(r.id); }
    assert.equal(machine.snapshot().health.opponent, 0);
    const next = machine.beginSpin(neutral()); assert.equal(next.healthBefore.opponent, 3);
    assert.equal(next.healthAfter.opponent, 3);
});
check('5000 seeded rounds preserve stopped-count attacks and every KO guarantee', () => {
    let seed = 137; const rng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    let health = { player: 3, opponent: 3 }; let lineup = rules.startLineup(); let defeats = 0;
    for (let id = 1; id <= 5000; id++) {
        const r = rules.resolveSpin(rules.randomBoard(rng), health, 10, id, {}, rules.emptyNudge(), lineup);
        rules.validateBoard(r.board); rules.validateBoard(r.landedBoard);
        // 角色會輪替：數量以這手上場的角色圖騰計算。
        const c = rules.countFighters(r.landedBoard, r.fighters); assert.deepEqual(c, r.counts);
        const winner = c.player === c.opponent ? null : c.player > c.opponent ? 'player' : 'opponent';
        assert.equal(r.attacks.length, winner ? 1 : 0);
        if (winner) assert.equal(r.attacks[0].attacker, winner);
        r.defeated.forEach(fighter => {
            defeats++; assert(c[fighter] >= 3); assert.equal(r.healthAfter[fighter], 0);
            const row = r.guaranteedRows[fighter];
            assert(r.board.every(col => col[row] === 'WILD'));
            assert(r.wins.some(win => win.kind === 'ways' &&
                [0, 1, 2].every(reel => win.cells.some(cell => cell.reel === reel && cell.row === row))));
            assert(r.win > 0);
        });
        assert.equal(r.win, r.wins.reduce((n, win) => n + win.amount, 0)); health = r.healthAfter; lineup = r.lineup;
    }
    assert(defeats > 500); console.log('  KO guarantees checked: ' + defeats);
});
check('reject malformed boards and invalid RNG', () => {
    assert.throws(() => rules.resolveSpin([['M1']], {player:3,opponent:3}, 10, 1));
    assert.throws(() => rules.randomBoard(() => 1)); assert.throws(() => rules.randomBoard(() => NaN));
});
check('80 percent automatic guard boundary applies to either fighter', () => {
    assert.equal(rules.DEFAULT_DEFENSE_PROBABILITY, 0.8);
    for (const attacker of ['player', 'opponent']) {
        const target = attacker === 'player' ? 'opponent' : 'player';
        const board = neutral(); board[0][0] = rules.FIGHTER_SYMBOL[attacker];
        for (const sample of [0, 0.799999, 0.8, 0.999999]) {
            let calls = 0;
            const machine = new SlotMachine(1000, 10, () => { calls++; return sample; });
            const r = machine.beginSpin(board);
            assert.equal(r.attacks[0].outcome, sample < 0.8 ? 'blocked' : 'hit');
            assert.equal(r.healthAfter[target], sample < 0.8 ? 3 : 2);
            machine.snapshot(); assert.throws(() => machine.beginSpin(board));
            machine.settleSpin(r.id);
            assert.equal(calls, 1, 'One roll per attack, no rerolls when displaying or settling');
        }
    }
});
check('ties skip random reaction; explicit guard/hit results override automatic selection', () => {
    let calls = 0;
    const machine = new SlotMachine(1000, 10, () => { calls++; return 0; });
    const tie = machine.beginSpin(neutral()); machine.settleSpin(tie.id);
    const board = neutral(); board[0][0] = 'Symbol05';
    const hit = machine.beginSpin(board, {defending:[]}); machine.settleSpin(hit.id);
    assert.equal(hit.attacks[0].outcome, 'hit');
    const block = machine.beginSpin(board, {defending:['opponent']}); machine.settleSpin(block.id);
    assert.equal(block.attacks[0].outcome, 'blocked'); assert.equal(calls, 0);
});
check('configured reaction probability matches 100 uniformly spaced samples', () => {
    const board = neutral(); board[0][0] = 'M1';
    for (const probability of [0, 0.2, 0.8, 1]) {
        let blocked = 0;
        for (let i = 0; i < 100; i++) {
            const machine = new SlotMachine(1000, 10, () => (i + 0.5) / 100, probability);
            if (machine.beginSpin(board).attacks[0].outcome === 'blocked') blocked++;
        }
        assert.equal(blocked, probability * 100);
    }
});
check('invalid reaction randomness leaves balance, HP and round unchanged', () => {
    const board = neutral(); board[0][0] = 'Symbol05';
    for (const sample of [-1, 1, NaN, Infinity]) {
        const machine = new SlotMachine(1000, 10, () => sample);
        const before = machine.snapshot(); assert.throws(() => machine.beginSpin(board));
        assert.deepEqual(machine.snapshot(), before);
    }
    for (const probability of [-0.1, 1.1, NaN, Infinity]) {
        assert.throws(() => new SlotMachine(1000, 10, Math.random, probability));
    }
});
check('5000 automatic rounds keep blocked HP and Wild KO guarantees consistent', () => {
    let seed = 255; const rng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const machine = new SlotMachine(100000, 10, rng);
    let attacks = 0, blocks = 0, defeats = 0;
    for (let i = 0; i < 5000; i++) {
        const r = machine.beginSpin();
        const c = rules.countFighters(r.landedBoard, r.fighters);
        assert.deepEqual(c, r.counts);
        if (r.attacks.length) {
            attacks++;
            const a = r.attacks[0];
            assert(c[a.attacker] > c[a.target]);
            if (a.outcome === 'blocked') {
                blocks++; assert.deepEqual(r.healthAfter, r.healthBefore);
                assert.deepEqual(r.hits, []); assert.deepEqual(r.defeated, []);
                assert.deepEqual(r.transformations, []); assert.deepEqual(r.landedBoard, r.board);
            } else {
                assert.equal(r.healthAfter[a.target], r.healthBefore[a.target] - 1);
            }
        } else assert.equal(c.player, c.opponent);
        for (const target of r.defeated) {
            defeats++; const row = r.guaranteedRows[target];
            assert(c[target] >= 3); assert(r.board.every(col => col[row] === 'WILD')); assert(r.win > 0);
        }
        machine.settleSpin(r.id); assert.deepEqual(machine.snapshot().health, r.healthAfter);
    }
    assert(attacks > 1000); assert(defeats > 50); assert(Math.abs(blocks / attacks - 0.8) < 0.03);
    console.log(`  automatic attacks=${attacks}, blocks=${blocks}, block rate=${(100*blocks/attacks).toFixed(2)}%, KO=${defeats}`);
});
check('each reel holds at most one SCATTER (random boards and explicit boards)', () => {
    let seed = 99; const rng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    let triples = 0;
    for (let i = 0; i < 20000; i++) {
        const board = rules.randomBoard(rng);
        board.forEach(col => assert(col.filter(s => s === 'SCATTER').length <= 1));
        if (board.every(col => col.includes('SCATTER'))) triples++;
    }
    assert(triples > 0, 'three scatters (one per reel) must still be reachable');
    // 固定 RNG 一直抽到 Scatter 區段時，同一輪第二格起改抽其他圖騰。
    const always = rules.randomBoard(() => 0.999);
    always.forEach(col => assert.equal(col.filter(s => s === 'SCATTER').length, 1));
    const doubled = neutral(); doubled[0][0] = doubled[0][1] = 'SCATTER';
    assert.throws(() => rules.resolveSpin(doubled, {player:3,opponent:3}, 10, 1));
    console.log('  random boards with three scatters: ' + triples);
});
check('three scatters give M1~M3 +3 nudge each and trigger the nudge intro', () => {
    const board = neutral(); board[0][1] = board[1][2] = board[2][3] = 'SCATTER';
    const r = rules.resolveSpin(board, {player:3,opponent:3}, 10, 1, {}, {M1: 1, M2: 0, M3: 2});
    assert.equal(r.nudgeTriggered, true);
    assert.deepEqual(r.nudgeGains, ['M1','M2','M3'].map(id => ({source:'scatter', id, amount:3})));
    assert.deepEqual(r.nudgeBefore, {M1:1, M2:0, M3:2});
    // 觸發後 nudge 玩法以 +3 後的數量開始，玩法結束全部用完。
    assert.deepEqual(r.nudgeFeature.startNudge, {M1:4, M2:3, M3:5});
    assert.deepEqual(r.nudgeAfter, {M1:0, M2:0, M3:0});
    assert.equal(r.totalWin, r.win + r.nudgeFeature.win);
    const two = neutral(); two[0][1] = two[1][2] = 'SCATTER';
    const none = rules.resolveSpin(two, {player:3,opponent:3}, 10, 1);
    assert.equal(none.nudgeTriggered, false); assert.deepEqual(none.nudgeGains, []);
});
check('only right-side M defeating left Symbol05 adds +1 nudge to that M', () => {
    const board = neutral(); board[0][0] = 'M1';
    const ko = rules.resolveSpin(board, {player:1,opponent:3}, 10, 2);
    assert.deepEqual(ko.defeated, ['player']);
    assert.deepEqual(ko.nudgeGains, [{source:'defeat', id:'M1', amount:1}]);
    assert.deepEqual(ko.nudgeAfter, {M1:1, M2:0, M3:0});
    // 命中但沒擊敗、防守、以及左方擊敗右方：都不加。
    assert.deepEqual(rules.resolveSpin(board, {player:3,opponent:3}, 10, 2).nudgeGains, []);
    assert.deepEqual(rules.resolveSpin(board, {player:1,opponent:3}, 10, 2, {defending:['player']}).nudgeGains, []);
    const left = neutral(); left[0][0] = 'Symbol05';
    const leftKo = rules.resolveSpin(left, {player:3,opponent:1}, 10, 2);
    assert.deepEqual(leftKo.defeated, ['opponent']); assert.deepEqual(leftKo.nudgeGains, []);
});
check('nudge counts persist across spins, commit only at settlement, survive cancellation, and are spent by the feature', () => {
    const machine = new SlotMachine(1000, 10, Math.random, 0);
    // M1 連續三次命中左方 → 第三次擊敗，M1 +1（未觸發玩法時跨手保留）。
    const right = neutral(); right[0][0] = 'M1';
    for (let i = 0; i < 3; i++) { const r = machine.beginSpin(right); machine.settleSpin(r.id); }
    assert.deepEqual(machine.snapshot().nudge, {M1:1, M2:0, M3:0});
    const scatter = neutral(); scatter[0][1] = scatter[1][2] = scatter[2][3] = 'SCATTER';
    machine.beginSpin(scatter); machine.cancelSpin();
    assert.deepEqual(machine.snapshot().nudge, {M1:1, M2:0, M3:0});
    const before = machine.snapshot().credits;
    const trigger = machine.beginSpin(scatter);
    assert.deepEqual(machine.snapshot().nudge, {M1:1, M2:0, M3:0});
    assert.deepEqual(trigger.nudgeFeature.startNudge, {M1:4, M2:3, M3:3});
    machine.settleSpin(trigger.id);
    assert.deepEqual(machine.snapshot().nudge, {M1:0, M2:0, M3:0});
    assert.equal(machine.snapshot().credits, before - 10 + trigger.totalWin);
    const snap = machine.snapshot(); snap.last.nudgeFeature.steps.length = 0; snap.last.nudgeFeature.finalBoard[0][0] = 'WILD';
    assert.equal(machine.snapshot().last.nudgeFeature.steps.length, trigger.nudgeFeature.steps.length);
    assert.deepEqual(machine.snapshot().last.nudgeFeature.finalBoard, trigger.nudgeFeature.finalBoard);
});
/** 逐步重播 nudge 玩法，確認每一步都符合規格；回傳統計。 */
function replayFeature(feature, bet) {
    const stats = { push: 0, quietPush: 0, skill: { M1: 0, M2: 0, M3: 0 }, cascade: 0 };
    let board = rules.cloneBoard(feature.startBoard); const counts = { ...feature.startNudge };
    let reel = 0; let paid = 0;
    const ways = b => rules.waysWins(b, bet);
    const startHasWin = ways(board).length > 0;
    feature.steps.forEach((step, index) => {
        if (step.kind === 'cascade') {
            stats.cascade++;
            const wins = ways(board);
            assert(wins.length, 'cascade only when the board has a ways win');
            assert.deepEqual(step.wins, wins);
            const removed = new Set(); wins.forEach(w => w.cells.forEach(c => removed.add(`${c.reel}:${c.row}`)));
            assert.equal(step.removed.length, removed.size);
            const next = board.map((column, r) => {
                const survivors = column.filter((_, row) => !removed.has(`${r}:${row}`));
                assert.equal(step.fills[r].length, 4 - survivors.length);
                step.fills[r].forEach(s => assert.notEqual(s, 'SCATTER'));
                return [...step.fills[r], ...survivors];
            });
            assert.deepEqual(step.board, next);
            // 只有起始盤面本來就有中獎時，第一次消牌不派彩（主遊戲已派過）。
            assert.equal(step.paid, !(index === 0 && startHasWin));
            assert.equal(step.win, step.paid ? wins.reduce((n, w) => n + w.amount, 0) : 0);
            paid += step.win;
        } else if (step.kind === 'push') {
            assert.equal(ways(board).length, 0, 'push only when nothing can be cleared');
            while (counts[rules.NUDGE_IDS[reel]] === 0) reel++;
            assert.equal(step.reel, reel, 'reels are pushed in order 1 → 2 → 3');
            assert.notEqual(step.incoming, 'SCATTER');
            const next = rules.cloneBoard(board); next[reel] = [step.incoming, ...board[reel].slice(0, 3)];
            assert.deepEqual(step.board, next);
            counts[rules.NUDGE_IDS[reel]]--;
            stats.push++;
            if (!ways(step.board).length) stats.quietPush++;
        } else {
            const prev = feature.steps[index - 1];
            assert(prev && prev.kind === 'push' && !ways(prev.board).length, 'skill only right after a push that cannot clear');
            assert.equal(step.reel, prev.reel);
            stats.skill[step.id]++;
            if (step.id === 'M3') {
                assert.deepEqual(step.changes, []); assert.deepEqual(step.board, board);
                counts[rules.NUDGE_IDS[reel]] += 1;
            } else {
                if (step.id === 'M1') {
                    assert.equal(step.changes.length, 3);
                    step.changes.forEach(c => { assert.notEqual(c.from, 'WILD'); assert.equal(c.to, 'WILD'); });
                } else {
                    assert(step.changes.length >= 1 && step.changes.length <= 3);
                    assert.equal(new Set(step.changes.map(c => c.to)).size, 1);
                    step.changes.forEach(c => assert.notEqual(c.from, c.to));
                }
                const next = rules.cloneBoard(board);
                step.changes.forEach(c => { assert.equal(board[c.reel][c.row], c.from); next[c.reel][c.row] = c.to; });
                assert.deepEqual(step.board, next);
                assert(ways(step.board).length > 0, `${step.id} skill must guarantee a clearable board`);
            }
        }
        board = step.board;
        assert.deepEqual(step.nudge, counts);
    });
    assert.equal(ways(board).length, 0, 'feature ends when nothing can be cleared');
    assert.deepEqual(counts, {M1:0, M2:0, M3:0}); assert.deepEqual(feature.finalNudge, counts);
    assert.deepEqual(feature.finalBoard, board); assert.equal(feature.win, paid);
    return stats;
}
check('nudge feature: cascade until no win, push reels 1→2→3, 10% skills (M1 wilds, M2 fix, M3 +1)', () => {
    let seed = 2024; const rng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const total = { push: 0, quietPush: 0, skill: { M1: 0, M2: 0, M3: 0 }, cascade: 0 };
    for (let i = 0; i < 1500; i++) {
        const board = rules.randomBoard(rng);
        board.forEach(column => { for (let row = 0; row < 4; row++) if (column[row] === 'SCATTER') column[row] = 'Symbol02'; });
        board[0][i % 4] = board[1][(i + 1) % 4] = board[2][(i + 2) % 4] = 'SCATTER';
        const nudge = { M1: 3 + (i % 3), M2: 3, M3: 3 + (i % 2) };
        const feature = rules.resolveNudgeFeature(board, nudge, 10, rng);
        const stats = replayFeature(feature, 10);
        ['push', 'quietPush', 'cascade'].forEach(key => { total[key] += stats[key]; });
        rules.NUDGE_IDS.forEach(id => { total.skill[id] += stats.skill[id]; });
    }
    const skills = total.skill.M1 + total.skill.M2 + total.skill.M3;
    const rate = skills / total.quietPush;
    console.log(`  feature: ${total.push} pushes, ${total.quietPush} quiet, ${skills} skills (${(rate * 100).toFixed(1)}%: M1 ${total.skill.M1} / M2 ${total.skill.M2} / M3 ${total.skill.M3}), ${total.cascade} cascades`);
    assert(rate > 0.08 && rate < 0.12, 'skill chance stays around 10%');
    rules.NUDGE_IDS.forEach(id => assert(total.skill[id] > 0, `${id} skill appears`));
});
check('nudge feature: start board win is cleared without paying twice; spin result carries it', () => {
    let seed = 7; const rng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const board = neutral(); board[0][0] = board[1][0] = board[2][0] = 'M2';
    board[0][3] = board[1][3] = board[2][3] = 'SCATTER';
    const r = rules.resolveSpin(board, {player:3,opponent:3}, 10, 1, {}, rules.emptyNudge(), rules.startLineup(), rng);
    assert.equal(r.win, 16 + 20);
    const first = r.nudgeFeature.steps[0];
    assert.equal(first.kind, 'cascade'); assert.equal(first.paid, false); assert.equal(first.win, 0);
    replayFeature(r.nudgeFeature, 10);
    assert.equal(r.totalWin, r.win + r.nudgeFeature.win);
    const plain = neutral();
    assert.equal(rules.resolveSpin(plain, {player:3,opponent:3}, 10, 1).nudgeFeature, null);
});
check('defeated fighter is replaced by the next roster character at the next spin (left 05→03→01, right M1→M2→M3, then loop)', () => {
    assert.deepEqual(rules.FIGHTER_ROSTER, { player: ['Symbol05', 'Symbol03', 'Symbol01'], opponent: ['M1', 'M2', 'M3'] });
    // 不含任何角色圖騰的底盤（neutral() 有 Symbol01／03，換到左方第 2、3 個角色後會被算進數量）。
    const plain = () => [['Symbol02','Symbol04','Symbol02','Symbol04'], ['Symbol04','Symbol02','Symbol04','Symbol02'],
        ['Symbol02','Symbol04','Symbol04','Symbol02']];
    const machine = new SlotMachine(100000, 10, Math.random, 0);
    const beat = (side) => {
        // 用這手會上場的角色圖騰做多數（防守機率 0），連打三下擊敗對手。
        let last;
        for (let i = 0; i < 3; i++) {
            const board = plain();
            const fighters = rules.lineupSymbols(rules.enteringLineup(machine.snapshot().health, machine.snapshot().lineup));
            board[0][0] = board[1][0] = fighters[side];
            last = machine.beginSpin(board, { defending: [] }); machine.settleSpin(last.id);
        }
        return last;
    };
    const order = [];
    for (let round = 0; round < 4; round++) {
        const ko = beat('player');
        assert.deepEqual(ko.defeated, ['opponent']);
        // 擊敗當手結算後仍是被擊敗的角色、0 血；下一手開轉才換人。
        assert.equal(machine.snapshot().health.opponent, 0);
        assert.equal(machine.snapshot().fighters.opponent, ko.fighters.opponent);
        order.push(ko.fighters.opponent);
        const next = machine.beginSpin(plain(), { defending: [] }); machine.settleSpin(next.id);
        assert.deepEqual(next.entered, ['opponent']);
        assert.equal(next.healthBefore.opponent, 3);
        assert.equal(next.fighters.opponent, rules.FIGHTER_ROSTER.opponent[(round + 1) % 3]);
    }
    assert.deepEqual(order, ['M1', 'M2', 'M3', 'M1']);
    const leftOrder = [];
    for (let round = 0; round < 3; round++) {
        const ko = beat('opponent');
        assert.deepEqual(ko.defeated, ['player']);
        leftOrder.push(ko.fighters.player);
        // 右方目前角色擊敗左方：nudge 加在那個角色（這裡右方是 M2）。
        assert.deepEqual(ko.nudgeGains, [{ source: 'defeat', id: ko.fighters.opponent, amount: 1 }]);
        assert(ko.transformations.every(t => t.from === ko.fighters.player));
    }
    assert.deepEqual(leftOrder, ['Symbol05', 'Symbol03', 'Symbol01']);
    const back = machine.beginSpin(plain(), { defending: [] });
    assert.equal(back.fighters.player, 'Symbol05'); assert.deepEqual(back.entered, ['player']);
});
check('only the current fighter symbols count; cancelled spins do not change the lineup', () => {
    const board = [['M1','M1','Symbol02','Symbol04'], ['M2','Symbol04','Symbol02','Symbol04'], ['Symbol02','Symbol04','Symbol04','Symbol02']];
    const r = rules.resolveSpin(board, { player: 3, opponent: 3 }, 10, 1, { defending: [] }, rules.emptyNudge(), { player: 0, opponent: 1 });
    assert.deepEqual(r.fighters, { player: 'Symbol05', opponent: 'M2' });
    assert.deepEqual(r.counts, { player: 0, opponent: 1 });
    assert.deepEqual(r.entered, []);
    assert.throws(() => rules.enteringLineup({ player: 3, opponent: 3 }, { player: 3, opponent: 0 }));
    const machine = new SlotMachine(1000, 10, Math.random, 0);
    const right = neutral(); right[0][0] = 'M1';
    for (let i = 0; i < 3; i++) { const s = machine.beginSpin(right); machine.settleSpin(s.id); }
    const pending = machine.beginSpin(right); assert.equal(pending.fighters.player, 'Symbol03');
    machine.cancelSpin();
    assert.deepEqual(machine.snapshot().lineup, { player: 0, opponent: 0 });
    assert.equal(machine.snapshot().health.player, 0);
});
console.log(`${checks} checks passed.`);
