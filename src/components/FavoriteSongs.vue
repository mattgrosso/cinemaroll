<script>
// The Songs list: FavoriteComposers.vue with `kind` set to 'songs'. One
// component behind both music lists, so the two can't drift apart.
import FavoriteComposers from "./FavoriteComposers.vue";

export default {
  name: 'FavoriteSongs',
  extends: FavoriteComposers,
  props: {
    kind: {
      type: String,
      default: 'songs'
    }
  }
};
</script>
