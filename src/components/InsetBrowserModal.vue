<template>
  <!-- Teleported to <body> so no parent's stacking context can hold it under
       the bug button (report, 2026-11-27: the X sat right under it). -->
  <Teleport to="body">
    <div v-if="show" class="insetBrowserModal" @click.self="close">
      <div class="modal-content">
        <button type="button" class="close" aria-label="Close" @click="close">
          <i class="bi bi-x-lg"></i>
        </button>
        <iframe :src="url" width="100%" height="100%"/>
      </div>
    </div>
  </Teleport>
</template>

<script>
export default {
  props: {
    show: {
      type: Boolean,
      required: true,
    },
    url: {
      type: String,
      required: true,
    },
  },
  emits: ['close'],
  methods: {
    close () {
      this.$emit('close');
    },
  },
};
</script>

<style lang="scss" scoped>
/* Above the bug button (990) like every pop-up — PersonModal's level, 1000.
   It was 5, so after the bug button moved top-right (2026-11-15) it sat
   right on this pop-up's X. Starts below the status bar (--safe-top). */
.insetBrowserModal {
  background-color: rgba(0, 0, 0, 0.75);
  box-sizing: border-box;
  height: 100%;
  left: 0;
  overflow: hidden;
  padding: calc(0.75rem + var(--safe-top, 0px)) 0.75rem 0.75rem;
  position: fixed;
  top: 0;
  width: 100%;
  z-index: 1000;

  .modal-content {
    background-color: #fefefe;
    border-radius: 0.5rem;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
    padding: 0 8px 8px;
    position: relative;
    width: 100%;

    .close {
      align-items: center;
      align-self: flex-end;
      background: #fff;
      border: 1px solid #333;
      border-radius: 50%;
      color: #111;
      cursor: pointer;
      display: flex;
      flex: 0 0 auto;
      font-size: 1rem;
      height: 40px;
      justify-content: center;
      margin: 6px 0;
      padding: 0;
      width: 40px;

      &:active {
        background: #ddd;
      }
    }

    iframe {
      border: 0;
      flex: 1 1 auto;
      min-height: 0;
    }
  }
}
</style>
