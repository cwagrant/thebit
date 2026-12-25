<script setup lang="ts">
  import { computed, ref } from 'vue';

  const props = defineProps<{
    name: string;
  }>();

  const HEX_PATTERN = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

  // The picker only understands #rrggbb, so expand the #rgb shorthand for it.
  const toPickerValue = (hex: string) => {
    const digits = hex.replace(/^#/, "");
    const full = digits.length === 3 ? digits.split("").map((c) => c + c).join("") : digits;

    return `#${full.toLowerCase()}`;
  };

  const text = ref("#1e691b");
  const valid = computed(() => HEX_PATTERN.test(text.value.trim()));
  const pickerValue = computed(() => valid.value ? toPickerValue(text.value.trim()) : "#000000");

  const onPick = (event: Event) => {
    text.value = (event.target as HTMLInputElement).value;
  };
</script>

<template>
  <div class="column field has-addons mb-0 ml-2 is-align-items-center">
    <div class="control">
      <input
        type="color"
        class="color-picker"
        :value="pickerValue"
        aria-label="Pick a color"
        @input="onPick"
      >
    </div>
    <div class="control is-expanded">
      <input
        v-model="text"
        type="text"
        :name="props.name"
        class="input is-medium"
        :class="{ 'is-danger': !valid }"
        pattern="#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})"
        title="A hex color like #1E691B"
        placeholder="#1E691B"
        spellcheck="false"
        required
      >
    </div>
  </div>
</template>

<style scoped>
  .color-picker {
    width: 3rem;
    height: 2.5rem;
    padding: 0;
    margin-right: 0.5rem;
    border: none;
    background: none;
    cursor: pointer;
  }
</style>
