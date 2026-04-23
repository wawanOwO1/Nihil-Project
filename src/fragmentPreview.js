import { FragmentManager } from './game/fragments.js';
import { FragmentDraftUI } from './game/ui/fragmentDraft.js';

function makePlayerMirror(store) {
  return {
    applyFragment(id) {
      store.add(id);
    },
  };
}

function bindPreviewUi() {
  const drawBtn = document.getElementById('btn-preview-draw');
  const resetBtn = document.getElementById('btn-preview-reset');
  const metaEl = document.getElementById('preview-meta');
  const pickedEl = document.getElementById('preview-picked');

  if (!drawBtn || !resetBtn || !metaEl || !pickedEl) return;

  const manager = new FragmentManager(Math.random);
  const draftUI = new FragmentDraftUI();
  const owned = new Set();
  const playerMirror = makePlayerMirror(owned);

  let busy = false;
  let drawCount = 0;

  const renderMeta = () => {
    metaEl.textContent = [
      `Draw pile: ${manager.drawPile.length}`,
      `Used pile: ${manager.usedPile.length}`,
      `Owned: ${owned.size}`,
      `Hands opened: ${drawCount}`,
    ].join('  |  ');
  };

  const setBusy = (next) => {
    busy = next;
    drawBtn.disabled = next;
    resetBtn.disabled = next;
  };

  const drawHand = async () => {
    if (busy) return;
    const hand = manager.drawHand(3);
    if (hand.length === 0) {
      pickedEl.textContent = 'No cards left to draw. Press RESET STACK.';
      renderMeta();
      return;
    }

    drawCount += 1;
    setBusy(true);
    pickedEl.textContent = '';
    renderMeta();

    try {
      const pickedId = await draftUI.show(hand);
      const picked = manager.resolveHand(hand, pickedId, playerMirror);
      pickedEl.textContent = picked
        ? `Picked: ${picked.name} (${picked.kind})`
        : 'No card was picked.';
    } finally {
      setBusy(false);
      renderMeta();
    }
  };

  const reset = () => {
    if (busy) return;
    manager.reset();
    owned.clear();
    drawCount = 0;
    pickedEl.textContent = 'Stack reset.';
    renderMeta();
  };

  drawBtn.addEventListener('click', () => {
    drawHand().catch((err) => {
      console.error(err);
      pickedEl.textContent = 'Preview error. Check console.';
      setBusy(false);
    });
  });

  resetBtn.addEventListener('click', reset);
  renderMeta();
}

bindPreviewUi();
