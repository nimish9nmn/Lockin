<script lang="ts">
  import { CheckCircle2, Trash2 } from "@lucide/svelte";
  import { slide } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import type { Snippet } from "svelte";

  type Props = {
    onSwipeLeft?: () => void;
    onSwipeRight?: () => void;
    onClick?: () => void;
    children?: Snippet;
    leftAccessory?: Snippet;
    rightAccessory?: Snippet;
    expanded?: Snippet;
    isExpanded?: boolean;
    leftActionLabel?: string;
    rightActionLabel?: string;
    disabled?: boolean;
  };

  let {
    onSwipeLeft,
    onSwipeRight,
    onClick,
    children,
    leftAccessory,
    rightAccessory,
    expanded,
    isExpanded = false,
    leftActionLabel = "Done",
    rightActionLabel = "Delete",
    disabled = false
  }: Props = $props();

  const SWIPE_THRESHOLD = 80;
  const MAX_TRANSLATE = 2000;
  const HORIZONTAL_LOCK = 6;

  let translateX = $state(0);
  let isDragging = $state(false);
  let didTrigger = $state(false);
  let startX = 0;
  let startY = 0;
  let currentX = 0;
  let currentY = 0;
  let isHorizontalSwipe = false;
  let hasMoved = false;
  let activePointerId: number | null = null;

  // Returns true if the element should be treated as a passive click target
  // (i.e. the swipe gesture should NOT start).
  function isInteractiveTarget(el: EventTarget | null): boolean {
    if (!(el instanceof HTMLElement)) return false;
    return !!el.closest(
      'button, input, select, textarea, a, label, [role="button"], [data-no-swipe]'
    );
  }

  function onPointerDown(e: PointerEvent) {
    if (disabled) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (isInteractiveTarget(e.target)) return; // let buttons handle their own clicks
    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    currentX = e.clientX;
    currentY = e.clientY;
    isDragging = false;
    isHorizontalSwipe = false;
    hasMoved = false;
    didTrigger = false;
    translateX = 0;

    // Listen on document so we get all moves even if the pointer leaves the row.
    // The button's native `click` event still fires because we never call setPointerCapture.
    document.addEventListener("pointermove", onDocPointerMove);
    document.addEventListener("pointerup", onDocPointerUp);
    document.addEventListener("pointercancel", onDocPointerCancel);
  }

  function onDocPointerMove(e: PointerEvent) {
    if (e.pointerId !== activePointerId) return;
    currentX = e.clientX;
    currentY = e.clientY;
    const dx = currentX - startX;
    const dy = currentY - startY;

    if (!hasMoved) {
      if (Math.abs(dx) < HORIZONTAL_LOCK && Math.abs(dy) < HORIZONTAL_LOCK) return;
      hasMoved = true;
      isHorizontalSwipe = Math.abs(dx) > Math.abs(dy);
      if (isHorizontalSwipe) {
        isDragging = true;
      }
    }

    if (isHorizontalSwipe) {
      // Clamp + apply resistance
      const sign = dx < 0 ? -1 : 1;
      const abs = Math.min(Math.abs(dx), MAX_TRANSLATE);
      translateX = sign * abs;
      e.preventDefault();
    } else if (Math.abs(dy) > 30) {
      // Vertical scroll — abort swipe
      cleanup();
    }
  }

  function onDocPointerUp(e: PointerEvent) {
    if (e.pointerId !== activePointerId) return;
    const dx = currentX - startX;
    if (isDragging && !didTrigger && Math.abs(dx) >= SWIPE_THRESHOLD) {
      didTrigger = true;
      if (dx < 0) onSwipeLeft?.();
      else onSwipeRight?.();
    }
    cleanup();
    // Snap back after a tick so the action background fades cleanly
    setTimeout(() => { translateX = 0; }, 0);
  }

  function onDocPointerCancel(e: PointerEvent) {
    if (e.pointerId !== activePointerId) return;
    cleanup();
    translateX = 0;
  }

  function cleanup() {
    isDragging = false;
    isHorizontalSwipe = false;
    hasMoved = false;
    activePointerId = null;
    document.removeEventListener("pointermove", onDocPointerMove);
    document.removeEventListener("pointerup", onDocPointerUp);
    document.removeEventListener("pointercancel", onDocPointerCancel);
  }

  // Visual state
  let leftReveal = $derived(translateX > 0);
  let rightReveal = $derived(translateX < 0);
  let leftIntensity = $derived(Math.min(Math.abs(translateX) / SWIPE_THRESHOLD, 1));
  let rightIntensity = $derived(Math.min(Math.abs(translateX) / SWIPE_THRESHOLD, 1));
  let transformStyle = $derived(
    isDragging
      ? `transform: translateX(${translateX}px); transition: none;`
      : `transform: translateX(${translateX}px);`
  );
</script>

<div
  class="relative overflow-hidden rounded-xl"
  onpointerdown={onPointerDown}
  onclick={onClick}
  role="presentation"
>
  <!-- Left background (revealed when swiping right) -->
  <div
    class="absolute inset-0 flex items-center justify-start pl-5 text-canvas font-bold pointer-events-none"
    style="background: rgb(89, 212, 153); opacity: {leftReveal ? leftIntensity : 0};"
  >
    <CheckCircle2 size={18} />
    <span class="ml-2 text-body-sm">{leftActionLabel}</span>
  </div>

  <!-- Right background (revealed when swiping left) -->
  <div
    class="absolute inset-0 flex items-center justify-end pr-5 text-canvas font-bold pointer-events-none"
    style="background: rgb(255, 97, 97); opacity: {rightReveal ? rightIntensity : 0};"
  >
    <span class="mr-2 text-body-sm">{rightActionLabel}</span>
    <Trash2 size={18} />
  </div>

  <!-- Main content (translates) -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="relative z-10 bg-transparent select-none"
    style={transformStyle}
  >
    <div class="flex items-center group">
      {#if leftAccessory}
        <div class="ml-3 w-7 h-7 flex items-center justify-center flex-shrink-0">
          {@render leftAccessory()}
        </div>
      {:else}
        <div class="w-3 flex-shrink-0"></div>
      {/if}

      <div class="flex-1 min-w-0">
        {@render children?.()}
      </div>

      {#if rightAccessory}
        <div class="flex-shrink-0 ml-3">
          {@render rightAccessory()}
        </div>
      {/if}
    </div>

    {#if isExpanded && expanded}
      <div class="pr-3 pl-12" transition:slide={{ duration: 220, easing: cubicOut }}>
        {@render expanded()}
      </div>
    {/if}
  </div>
</div>
