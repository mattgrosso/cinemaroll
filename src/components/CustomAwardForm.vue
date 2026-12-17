<template>
  <!-- The add-your-own-award form, and (report 2026-12-17: "I need a way to
       edit a category after I add it") the same form filled in for an edit.
       Its state lives in PersonalAwardsModal; this only draws it. Styles are
       the modal's (.custom-award-*). -->
  <div class="custom-award-form">
    <input
      ref="input"
      :value="name"
      type="text"
      class="form-control custom-award-input"
      placeholder="Best Needle Drop"
      maxlength="60"
      @input="$emit('update:name', $event.target.value)"
      @keyup.enter="$emit('submit')"
      @keyup.esc="$emit('cancel')"
    >
    <!-- Who it goes to. A film is the common case, but an honorary award is
         exactly the one that often isn't ("I definitely need to be able to do
         honorary awards to people"), and the pool differs entirely. -->
    <div class="custom-award-types" role="radiogroup" aria-label="What this award goes to">
      <button
        v-for="option in typeOptions"
        :key="option.value"
        type="button"
        role="radio"
        class="custom-award-type"
        :class="{ active: type === option.value }"
        :aria-checked="type === option.value"
        @click="$emit('update:type', option.value)"
      >{{ option.label }}</button>
    </div>
    <!-- Editing only: switching between a film and a person can't keep the
         picks, so the form says so before Save does it. -->
    <p v-if="warning" class="custom-award-warning">{{ warning }}</p>

    <!-- Every year (2026-12-16, Matt: "a way to manually add a new award
         category to all of my years"). Off by default when adding. -->
    <button
      type="button"
      role="switch"
      class="custom-award-every-year"
      :class="{ active: everyYear }"
      :aria-checked="everyYear"
      @click="$emit('update:everyYear', !everyYear)"
    >
      <i class="bi" :class="everyYear ? 'bi-check-square-fill' : 'bi-square'"></i>
      <span>Every year</span>
      <span class="custom-award-every-year-note">{{ everyYearNote }}</span>
    </button>

    <div class="custom-award-actions">
      <button type="button" class="btn btn-sm btn-outline-light" @click="$emit('cancel')">Cancel</button>
      <button type="button" class="btn btn-sm btn-warning custom-award-submit" :disabled="!name.trim()" @click="$emit('submit')">{{ submitLabel }}</button>
    </div>
    <p v-if="error" class="custom-award-error">{{ error }}</p>
  </div>
</template>

<script>
export default {
  name: 'CustomAwardForm',
  props: {
    name: { type: String, default: '' },
    type: { type: String, default: 'movie' },
    everyYear: { type: Boolean, default: false },
    everyYearNote: { type: String, default: '' },
    error: { type: String, default: null },
    warning: { type: String, default: null },
    submitLabel: { type: String, default: 'Add' }
  },
  emits: ['update:name', 'update:type', 'update:everyYear', 'submit', 'cancel'],
  computed: {
    typeOptions () {
      return [
        { value: 'movie', label: 'A film' },
        { value: 'person', label: 'A person' }
      ];
    }
  },
  methods: {
    focus () {
      this.$refs.input?.focus?.();
    }
  }
};
</script>
