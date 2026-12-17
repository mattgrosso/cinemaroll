<template>
  <div class="personal-awards">
    <div v-if="!pageMode && firstEligibleYear != null" class="prompt-card" role="alert" @click="openModal">
      <span class="prompt-badge prompt-badge-awards"><i class="bi bi-trophy-fill"></i></span>
      <span class="prompt-body">
        <span class="prompt-label">{{ awardNameSingular }}</span>
        <p class="prompt-text">{{ promptCopy.text }}</p>
        <a class="prompt-action prompt-action-awards" @click.stop="openModal">{{ promptCopy.action }}</a>
      </span>
    </div>
    <Modal :show="showModal" :page="pageMode" @close="closeModal">
      <template v-slot:header>
        <div v-if="!selectedCategory" class="text-center awards-header" :class="{ 'awards-header-page': pageMode }">
          <!-- "The 2026 Oscars", not "The Oscars 2026" — the award name is
               explicitly shaped to read like the Oscars, so the year belongs
               in front of it (2026-08-17). Home's pop-up only: on the Awards
               tab the ceremony and year strips right above already say it, and
               the heading pushed the categories off the first screen (report,
               2026-10-27). -->
          <template v-if="!pageMode">
            <h2 class="mb-1">{{ awardHeading }}</h2>
            <p class="mb-0">Your own annual awards</p>
          </template>

          <!-- New Movies Notification: dark card + poster row (house style:
               posters over text, no Bootstrap alert-info blue on dark) -->
          <div v-if="hasNewMovies && !awardsLoading" class="new-movies-card text-start">
            <h6 class="new-movies-title">
              Movies you&rsquo;ve watched since you last nominated
            </h6>
            <!-- Banners with the title set on them (Matt, 2026-12-10: the row
                 of small posters "just shows like a tiny little poster … the
                 banners would fit nicer there, maybe … with the title printed
                 on it in a nice script"). The film's backdrop, its name in the
                 logo's Lobster; a film with no backdrop gets a plain dark
                 banner with the same title. -->
            <div class="new-movies-row">
              <div v-for="entry in newMoviesForCurrentYear" :key="entry.movie.id" class="new-movie-banner" :class="{ 'is-plain': !newMovieBanner(entry) }">
                <img v-if="newMovieBanner(entry)" :src="newMovieBanner(entry)" alt="" class="new-movie-banner-image">
                <span class="new-movie-banner-title">{{ entry.movie.title }}</span>
              </div>
            </div>
          </div>
        </div>
      </template>
      <template v-slot:body>
        <div class="awards-form" :class="{ 'awards-form-page': pageMode }">
          <!-- Drill-down slider (feedback iteration three, the keeper):
               ONE full-width column of categories; choosing one slides the
               whole surface left to expose the detail pane, and the slim
               rail on the detail pane's left edge slides back. All motion
               is a single transform, so it cannot read as janky. -->
          <!-- Until the saved awards arrive, the year would read as empty —
               and saving it would write that empty year over the real one
               (report 2026-10-12: "none of my progress was saved"). -->
          <div v-if="awardsLoading" class="awards-loading" role="status">
            <template v-if="awardsLoadFailed">
              <p class="awards-loading-text">Couldn&rsquo;t load your saved awards. Check your connection and try again.</p>
              <button type="button" class="btn btn-outline-light awards-loading-retry" @click="loadSavedAwards">Try again</button>
            </template>
            <template v-else>
              <span class="spinner-border spinner-border-sm" aria-hidden="true"></span>
              <p class="awards-loading-text">Loading your saved awards&hellip;</p>
            </template>
          </div>
          <div v-else ref="awardsSlider" class="awards-slider" :class="{ 'showing-detail': Boolean(selectedCategory) }">
          <div class="awards-pane list-pane" :aria-hidden="Boolean(selectedCategory)">
          <div class="category-grid">
            <div class="category-buttons">
              <!-- Drill rows: name + status on the left, chevron on the
                   right — the row shape that says "slides through to a
                   detail pane" (feedback: the UI should indicate the slide). -->
              <button
                v-for="category in categories"
                :key="category.key"
                type="button"
                class="category-btn"
                :data-category-key="category.key"
                :class="{'completed': category.completed, 'disabled': category.disabled, 'has-banner': Boolean(categoryBannerStyle(category.key))}"
                :style="categoryBannerStyle(category.key)"
                :disabled="category.disabled"
                :title="category.disabledReason || ''"
                @click="onCategoryTileClick(category)"
              >
                <span class="category-row-main">
                  <span class="category-name">{{ category.name }}</span>
                  <span class="category-winner" v-if="getCategoryWinner(category.key)">
                    {{ getCategoryWinner(category.key) }}
                  </span>
                  <span class="category-no-nominees" v-else-if="isCategoryMarkedAsNoNominees(category.key)">
                    No nominees
                  </span>
                  <!-- Shown for EVERY category, not just the ones still
                       undecided: "it would be nice if the nominee count was
                       visible for each category" (report
                       -P-HyPlss8uUwGJzLgN4). It used to be the third branch
                       of the same v-if chain, so the moment a category had a
                       winner its count disappeared — which is most of them,
                       once you've been through. -->
                  <span
                    v-if="!category.disabled && !isCategoryMarkedAsNoNominees(category.key)"
                    class="category-meta"
                  >
                    {{ getCategoryNomineeCount(category.key) }}
                    {{ getCategoryNomineeCount(category.key) === 1 ? 'nominee' : 'nominees' }}
                  </span>
                </span>
                <span class="category-row-side">
                  <span class="green-checkmark" v-if="category.completed">
                    <i class="bi bi-check"></i>
                  </span>
                  <i v-if="!category.disabled" class="bi bi-chevron-right category-chevron"></i>
                </span>
              </button>
            </div>

            <!-- Invent an award (2026-08-20). Sits after the standard list
                 rather than above it: the thirteen are the ceremony, this is
                 the honorary extra. -->
            <div class="custom-award-add">
              <button
                v-if="!addingCustomAward"
                type="button"
                class="custom-award-open"
                @click="openCustomAwardForm"
              >
                <i class="bi bi-plus-lg"></i> Add your own award
              </button>

              <CustomAwardForm
                v-else
                ref="customAwardForm"
                v-model:name="customAwardName"
                v-model:type="customAwardType"
                v-model:every-year="customAwardEveryYear"
                :every-year-note="everyYearNote"
                :error="customAwardError"
                submit-label="Add"
                @submit="addCustomAward"
                @cancel="cancelCustomAward"
              />
            </div>
          </div>

          </div><!-- /list-pane -->

          <div class="awards-pane detail-pane">
          <div v-if="selectedCategory" ref="categoryPanel" class="category-detail">
            <!-- No back link here any more - it lives in the sticky bar
                 below, alone: "I don't want that categories link to be
                 duplicated. You can get rid of the one that isn't sticky"
                 (2026-08-21). The trash followed it the same day - the reveal
                 tap lives in the sticky bar, so a button that appeared up
                 here materialised off-screen once you'd scrolled. The bar's
                 one remaining job is Remove award for a custom category. -->
            <div v-if="selectedCategoryIsCustom" class="panel-bar">
              <!-- An invented award can be un-invented; the thirteen standard
                   ones cannot. Offered here rather than as an × on the
                   category row, because those rows are <button>s and a button
                   inside a button is invalid markup. -->
              <!-- Report 2026-12-17: "I need a way to edit a category after
                   I add it". Same form as adding, filled in; the key stays,
                   so nominees, winner and Trophy Case history stay too. -->
              <button
                v-if="selectedCategoryIsCustom && !editingCustomAwardKey"
                type="button"
                class="panel-edit"
                @click="openEditCustomAward"
              >
                Edit award
              </button>
              <button
                v-if="selectedCategoryIsCustom"
                type="button"
                class="panel-remove"
                @click="removeCustomAward"
              >
                {{ selectedAwardIsEveryYear ? 'Remove from this year' : 'Remove award' }}
              </button>
              <!-- An every-year award is removed one year at a time; this is
                   the separate choice to stop it reaching years started later. -->
              <button
                v-if="selectedAwardIsEveryYear"
                type="button"
                class="panel-remove"
                @click="stopAwardEveryYear"
              >
                Stop adding to new years
              </button>
            </div>
            <CustomAwardForm
              v-if="editingCustomAwardKey && editingCustomAwardKey === selectedCategory"
              ref="customAwardEditForm"
              v-model:name="customAwardName"
              v-model:type="customAwardType"
              v-model:every-year="customAwardEveryYear"
              class="custom-award-edit"
              :every-year-note="everyYearNote"
              :error="customAwardError"
              :warning="customAwardTypeWarning"
              :submit-label="customAwardTypeWarning ? 'Save and clear picks' : 'Save'"
              @submit="saveCustomAwardEdit"
              @cancel="cancelCustomAward"
            />
            <!-- Sticky Top Section (the promoted category tile above is the
                 header — tapping it reveals Matt's trash, the × collapses) -->
            <!-- 1px sentinel: when it scrolls off-screen the bar below is
                 pinned, and the safe-area shade turns on. -->
            <div ref="stickySentinel" class="sticky-sentinel" aria-hidden="true"></div>
            <!-- iPhone only in practice: while the bar is stuck, black out the
                 transparent status-bar / Dynamic Island strip above it so
                 nominees don't peek out around the island while scrolling.
                 env(safe-area-inset-top) is 0 elsewhere, so it renders as
                 nothing on desktop. -->
            <Teleport to="body">
              <div v-if="nomineesBarStuck" class="awards-safe-area-shade"></div>
            </Teleport>
            <div class="sticky-top-section">
              <!-- Which category this is. Bug report, 2026-08-20: "When I
                   click into a category on my personal awards, it doesn't
                   actually say anywhere what category I'm working on on that
                   page so if I look away and forget, I have to exit and come
                   back in order to see what category I'm in."
                   Inside the STICKY section deliberately: the panel bar above
                   scrolls away, and a name you lose the moment you scroll
                   down a grid of nominees is the same bug again. -->
              <!-- The ONLY back link (bug report 2026-08-21 put one here;
                   feedback the same day removed the panel-bar copy: "I don't
                   want that categories link to be duplicated"). One line,
                   per the same feedback: link on the left edge; category
                   title with the Current Nominees instruction under it as a
                   right-aligned block. Tapping the instruction still reveals
                   Matt's trash, as it did when it lived below. -->
              <div class="category-header-row">
                <button type="button" class="panel-back sticky-back" @click="backToCategories">
                  <i class="bi bi-chevron-left"></i> Categories
                </button>
                <div class="category-header-titles">
                  <h5 class="category-header">{{ getCurrentCategoryName() }}</h5>
                  <div class="nominees-instruction-row">
                    <!-- Deliberately unadvertised: revealed by tapping the
                         instruction text beside it. In the sticky bar WITH
                         its tap target ("the trash icon could appear to the
                         left hand side of the text", 2026-08-21) - when it
                         lived in the top bar, tapping the reveal after
                         scrolling made a button appear somewhere off-screen,
                         which reads as the tap doing nothing. -->
                    <button v-if="isMatt" v-show="showTrashIcon" type="button" class="panel-trash sticky-trash" title="Clear all nominees" @click="onTrashTap">
                      <i class="bi bi-trash3"></i>
                    </button>
                    <!-- The 2026-12-10 makeover ("needs love … make it read better"):
                         a quiet label, how many, and what a tap does next, in
                         plain words that change with where the category is. -->
                    <h6 class="section-title" @click="toggleTrashReveal">Nominees<span v-if="getCurrentNominees().length" class="nominee-count">{{ getCurrentNominees().length }}</span><span class="instruction-text">{{ nomineesHint }}</span></h6>
                  </div>
                </div>
              </div>

              <!-- Current Nominees - always visible; its heading moved up
                   into the header row (2026-08-21). -->
              <div class="current-nominees-section">
                <div class="current-nominees-gallery">
                  <!-- No nominees button when category is empty -->
                  <div v-if="getCurrentNominees().length === 0" class="no-nominees-placeholder">
                    <button
                      class="btn btn-sm btn-outline-secondary no-nominees-btn text-bg-dark"
                      @click="markCategoryAsNoNominees"
                    >
                      <i class="fas fa-ban"></i>
                      No nominees for now
                    </button>
                    <div class="helper-text">
                      Tap a film or person below to nominate
                    </div>
                  </div>

                  <div
                    v-for="nominee in getCurrentNominees()"
                    :key="getOptionId(nominee)"
                    class="current-nominee-poster"
                    :class="{'winner': isWinner(nominee)}"
                    @click="selectWinner(nominee)"
                    :title="getOptionTitle(nominee)"
                  >
                    <!-- Image -->
                    <div class="nominee-poster-image">
                      <img
                        v-if="isActingCategory(selectedCategory) && nominee.details && nominee.details.profile_path"
                        :src="`https://image.tmdb.org/t/p/w185${nominee.details.profile_path}`"
                        :alt="nominee.name"
                      >
                      <img
                        v-else-if="isActingCategory(selectedCategory)"
                        src="../assets/images/Image_not_available.png"
                        :alt="nominee.name"
                      >
                      <img
                        v-else-if="nominee.movie && nominee.movie.poster_path"
                        :src="`https://image.tmdb.org/t/p/w185${nominee.movie.poster_path}`"
                        :alt="getOptionTitle(nominee)"
                      >
                      <img
                        v-else
                        src="../assets/images/Image_not_available.png"
                        :alt="getOptionTitle(nominee)"
                      >

                      <!-- Winner crown overlay -->
                      <div v-if="isWinner(nominee)" class="winner-overlay">
                        <span class="winner-crown"><i class="bi bi-trophy-fill"></i></span>
                      </div>

                      <!-- Remove button -->
                      <button class="remove-nominee-btn" @click.stop="toggleNominee(nominee)">
                        <i class="bi bi-x"></i>
                      </button>
                    </div>

                    <!-- Name below.
                         Report -P1_WpzyTRahOiZTWLK2 (2026-09-15): "In the
                         nominees pane we don't need the name of the movie
                         below the poster." For a movie category the caption
                         was the title the poster already says — and said it
                         badly, truncated to nine characters plus an ellipsis.
                         Acting categories keep theirs: that caption is the
                         PERSON's name over a headshot, which no image states,
                         plus the roles they were nominated for. -->
                    <div v-if="isActingCategory(selectedCategory)" class="nominee-poster-name">
                      <div class="actor-name">
                        <!-- The whole name (house rule: names are never clipped; it was cut at nine letters). -->
                        {{ getOptionTitle(nominee) }}
                      </div>
                      <!-- The roles they were nominated for -->
                      <div v-if="nominee.allRoles" class="all-roles">
                        <div v-for="movieGroup in getGroupedRolesByMovie(nominee.allRoles)" :key="movieGroup.movieId" class="movie-group-entry">
                          <div class="role-movie">{{ movieGroup.movieTitle }}</div>
                          <div v-for="character in movieGroup.characters" :key="character" class="role-character">{{ character }}</div>
                        </div>
                      </div>
                    </div>
                  </div>

                </div>
              </div>
            </div>

            <!-- Available Options Section -->
            <div class="available-options-section">
              <h6 class="section-title">Add nominees</h6>
              <!-- Bug report (2026-08-21): "How are the movies sorted when I'm
                   nominating people for personal acting awards? It seems
                   random." It was never random - acting categories order the
                   films by your Performance score, others by the criterion
                   that category is about. Nothing on screen said so, and no
                   score was shown anywhere, so the order had no visible
                   justification. Saying it, and showing the score on each
                   film, is the whole fix. -->
              <p v-if="!loadingOptions && eligibleOptions.length" class="options-sort-note">
                {{ optionsTapHint }} Films ordered by your <strong>{{ sortCriterionLabel }}</strong> score, best first.
              </p>
              <!-- Loading state -->
              <div v-if="loadingOptions" class="loading-container">
                <div class="spinner-border" role="status">
                  <span class="visually-hidden">Loading...</span>
                </div>
                <p class="mt-2">Loading nominees...</p>
              </div>

              <!-- Movie-grouped options (for acting categories) -->
              <div v-else-if="isActingCategory(selectedCategory)" class="movie-groups">
                <div
                  v-for="movieGroup in eligibleOptionsByMovie"
                  :key="movieGroup.movieId"
                  class="movie-group"
                >
                  <!-- Movie header -->
                  <div class="movie-group-header">
                    <h6 class="movie-title">{{ movieGroup.movie.title }}</h6>
                    <span class="movie-year">({{ new Date(movieGroup.movie.release_date).getFullYear() }})</span>
                    <span v-if="sortScoreFor(movieGroup) !== null" class="movie-sort-score">
                      {{ sortCriterionLabel }} {{ sortScoreFor(movieGroup) }}
                    </span>
                  </div>

                  <!-- Cast members grid for this movie -->
                  <div class="nominees-grid">
                    <div
                      v-for="option in movieGroup.loadedCast"
                      :key="getOptionId(option)"
                      class="nominee-tile text-bg-dark"
                      :class="[{'winner': isWinner(option), 'sibling-conflict': Boolean(siblingConflictFor(option)) && !isNominee(option)}]"
                      @click="toggleNominee(option)"
                    >
                      <!-- Image container -->
                      <div class="nominee-image">
                        <img
                          v-if="isActingCategory(selectedCategory) && option.details && option.details.profile_path"
                          :src="`https://image.tmdb.org/t/p/w154${option.details.profile_path}`"
                          :alt="option.name"
                        >
                        <img
                          v-else-if="isActingCategory(selectedCategory)"
                          src="../assets/images/Image_not_available.png"
                          :alt="option.name"
                        >
                        <img
                          v-else-if="option.movie && option.movie.poster_path"
                          :src="`https://image.tmdb.org/t/p/w154${option.movie.poster_path}`"
                          :alt="getOptionTitle(option)"
                        >

                        <!-- Status overlay -->
                        <div class="nominee-status-overlay">
                          <span v-if="isWinner(option)" class="status-icon winner"><i class="bi bi-trophy-fill"></i></span>
                          <span v-else-if="isNominee(option)" class="status-icon nominee"><i class="bi bi-check"></i></span>
                        </div>
                      </div>

                      <!-- Text overlay -->
                      <div class="nominee-info-overlay">
                        <div class="nominee-title">{{ getOptionTitle(option) }}</div>
                        <div class="nominee-movie" v-if="getOptionMovie(option)">
                          {{ getOptionMovie(option) }}
                        </div>
                        <div class="nominee-role" v-if="getOptionRole(option)">
                          {{ getOptionRole(option) }}
                        </div>
                        <!-- Feedback: the same person+movie must not sit in
                             both lead and supporting — say WHY the tile
                             won't select instead of silently refusing. -->
                        <div v-if="siblingConflictFor(option)" class="nominee-conflict">
                          Already in {{ siblingConflictLabel(option) }}
                        </div>
                      </div>
                    </div>
                  </div>

                  <!-- Load more button for this movie -->
                  <div v-if="movieGroup.hasMore || movieGroup.isLoading" class="load-more-section">
                    <button
                      class="btn btn-sm btn-outline-secondary load-more-btn"
                      :disabled="movieGroup.isLoading"
                      @click="loadMoreForMovie(movieGroup.movieId)"
                    >
                      <span v-if="movieGroup.isLoading" class="spinner-border spinner-border-sm me-2" role="status"></span>
                      <i v-else class="fas fa-plus me-2"></i>
                      {{ movieGroup.isLoading ? 'Loading...' : 'Load more cast' }}
                    </button>
                  </div>
                </div>
              </div>

              <!-- A person-type custom award: films with their people,
                   ten billed actors each, a "More cast" per film, and a name
                   search across every film's whole cast and crew (Natalie,
                   2026-10-31: voice roles billed low couldn't be reached). -->
              <div v-else-if="isCustomPersonCategory(selectedCategory)" class="custom-person-options">
                <input
                  v-model="customPeopleQuery"
                  type="search"
                  class="form-control custom-award-input custom-people-search"
                  placeholder="Search everyone in these films"
                  aria-label="Search cast and crew by name or role"
                  autocomplete="off"
                  enterkeyhint="search"
                >
                <p v-if="customPeopleQuery.trim() && !customPersonGroups.length" class="custom-people-empty">
                  No one in this year's films matches "{{ customPeopleQuery.trim() }}".
                </p>
                <div class="movie-groups">
                  <div
                    v-for="group in customPersonGroups"
                    :key="group.movieId"
                    class="movie-group"
                  >
                    <div class="movie-group-header">
                      <h6 class="movie-title">{{ group.movie.title }}</h6>
                    </div>
                    <div class="nominees-grid">
                      <div
                        v-for="option in group.people"
                        :key="getOptionId(option)"
                        class="nominee-tile text-bg-dark"
                        :class="[{'winner': isWinner(option)}]"
                        @click="toggleNominee(option)"
                      >
                        <div class="nominee-image">
                          <img
                            v-if="option.movie && option.movie.poster_path"
                            :src="`https://image.tmdb.org/t/p/w154${option.movie.poster_path}`"
                            :alt="getOptionTitle(option)"
                          >
                          <img
                            v-else
                            src="../assets/images/Image_not_available.png"
                            :alt="getOptionTitle(option)"
                          >
                          <div class="nominee-status-overlay">
                            <span v-if="isWinner(option)" class="status-icon winner"><i class="bi bi-trophy-fill"></i></span>
                            <span v-else-if="isNominee(option)" class="status-icon nominee"><i class="bi bi-check"></i></span>
                          </div>
                        </div>
                        <div class="nominee-info-overlay">
                          <div class="nominee-title">{{ getOptionTitle(option) }}</div>
                          <div v-if="getOptionRole(option)" class="nominee-role">{{ getOptionRole(option) }}</div>
                        </div>
                      </div>
                    </div>
                    <div v-if="group.hasMore" class="load-more-section">
                      <button
                        type="button"
                        class="btn btn-sm btn-outline-secondary load-more-btn custom-more-cast"
                        @click="showMoreCustomCast(group.movieId)"
                      >
                        <i class="bi bi-plus-lg me-2"></i>More cast
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Simple grid for non-acting categories -->
              <div v-else class="simple-options">
                <div class="nominees-grid">
                  <div
                    v-for="option in eligibleOptions"
                    :key="getOptionId(option)"
                    class="nominee-tile text-bg-dark"
                    :class="[{'winner': isWinner(option)}]"
                    @click="toggleNominee(option)"
                  >
                    <!-- Image container -->
                    <div class="nominee-image">
                      <img
                        v-if="option.movie && option.movie.poster_path"
                        :src="`https://image.tmdb.org/t/p/w154${option.movie.poster_path}`"
                        :alt="getOptionTitle(option)"
                      >
                      <img
                        v-else
                        src="../assets/images/Image_not_available.png"
                        :alt="getOptionTitle(option)"
                      >

                      <!-- Status overlay -->
                      <div class="nominee-status-overlay">
                        <span v-if="isWinner(option)" class="status-icon winner"><i class="bi bi-trophy-fill"></i></span>
                        <span v-else-if="isNominee(option)" class="status-icon nominee"><i class="bi bi-check"></i></span>
                      </div>
                    </div>

                    <!-- Text overlay - conditional based on category -->
                    <div v-if="shouldShowTextOverlay(selectedCategory)" class="nominee-info-overlay">
                      <div class="nominee-title" :class="{ 'allow-wrap': selectedCategory === 'bestDirector' }">
                        {{ getOptionTitle(option) }}
                      </div>
                      <div v-if="isActingCategory(selectedCategory) && getOptionMovie(option)" class="nominee-movie">
                        {{ getOptionMovie(option) }}
                      </div>
                      <div v-if="isActingCategory(selectedCategory) && getOptionRole(option)" class="nominee-role">
                        {{ getOptionRole(option) }}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          </div><!-- /detail-pane -->
          </div><!-- /awards-slider -->
        </div>
      </template>
      <template v-slot:footer>
        <!-- Only show footer on category screen, not nomination screens -->
        <div v-if="!selectedCategory && !awardsLoading" class="awards-modal-footer w-100">
          <div v-if="completedCategories === totalCategories" class="completion-section w-100">
            <button
              class="btn btn-success w-100"
              @click="completeYearAndClose"
              :disabled="savingState"
            >
              <span v-if="savingState" class="spinner-border spinner-border-sm me-2" role="status"></span>
              <i v-else class="fas fa-trophy me-2"></i>
              {{ savingState ? 'Completing...' : `Complete ${currentYear} Awards` }}
            </button>
          </div>

          <div v-else class="progress-section text-center">
            <small>
              {{ completedCategories }} of {{ totalCategories }} categories complete
            </small>
          </div>
        </div>
      </template>
    </Modal>
  </div>
</template>

<script>
import { isShort } from '../assets/javascript/shorts.js';
import Modal from './Modal.vue';
import CustomAwardForm from './CustomAwardForm.vue';
import { getRating } from '../assets/javascript/GetRating.js';
import ErrorLogService from '../services/ErrorLogService.js';
import { scrollWindowTo } from '../utils/scrollWindowTo.js';
import { awardsReturnScrollTop } from '../assets/javascript/awardsReturnScroll.js';
import { pickEligibleAwardsYear } from '../utils/awards.js';
import { yearsMeetingAwardsThreshold, awardsPromptCopy, distinctNomineeCount, awardsYearNeedsInput } from '../assets/javascript/personalAwards.js';
import { PERSONAL_AWARD_CATEGORIES, categoriesForYear, customAwardKey, customAwardType as storedAwardType, customAwardEditsForYears, customCategoriesOnOpen, isCustomAwardKey, yearsToReceiveAward } from '../assets/javascript/personalAwardsCategories.js';
import { isEligibleForActingCategory } from '../assets/javascript/genderEligibility.js';
import { rememberedPerson, rememberPerson } from '../utils/personIdCache.js';
import { entriesEligibleFor, disabledReasonFor, GATED_CATEGORIES, countriesKnown } from '../assets/javascript/awardEligibility.js';
import { backfillProductionCountries } from '../assets/javascript/backfillProductionCountries.js';
import { customAwardPool, visibleCustomAwardGroups, CUSTOM_AWARD_CAST_DEPTH, CUSTOM_AWARD_CAST_STEP } from '../assets/javascript/customAwardPeople.js';
import { expandNomineeFromMinimal as expandNomineeFromMinimalShared, actingSiblingConflict, samePersonNominee, personNomineeKey } from '../assets/javascript/personalAwards.js';

// A pick is saved this long after the last tap, so a run of taps is one write.
export const AWARDS_SAVE_DELAY_MS = 1000;

export default {
  name: "PersonalAwardsModal",
  props: {
    allEntriesWithFlatKeywordsAdded: {
      type: Array,
      required: true
    },
    personalAwardName: {
      type: String,
      default: 'Oscar'
    },
    awardNameWithThe: {
      type: String,
      default: 'The Oscars'
    },
    awardNameSingular: {
      type: String,
      default: 'Oscar'
    },
    selectedYear: {
      type: Number,
      default: null
    },
    autoOpen: {
      type: Boolean,
      default: false
    },
    // Full-page rendering at /awards (PersonalAwardsScreen.vue): no notice
    // banner, the Modal shell in page mode, and closing emits 'closed' so
    // the route wrapper can navigate away.
    pageMode: {
      type: Boolean,
      default: false
    },
    // Home's embedded instance keeps only the "year is ready" notice —
    // opening from there NAVIGATES to the /awards page instead of popping
    // the overlay in place.
    navigateOnOpen: {
      type: Boolean,
      default: false
    }
  },
  components: {
    Modal,
    CustomAwardForm
  },
  data () {
    return {
      showModal: false,
      savingState: false,
      completingYear: false, // Flag to prevent saves after completion starts
      selectedCategory: null,
      currentYear: null,
      awardsData: {},
      // This year's invented awards, as { <key>: { name, createdAt } }.
      // Held beside awardsData rather than inside it: awardsData is
      // nominees/winner per category, and an award can exist with neither.
      customCategories: {},
      // The "add an award" row's open/typing state.
      addingCustomAward: false,
      customAwardName: '',
      // Most invented awards go to a film, so that is where the toggle starts.
      customAwardType: 'movie',
      customAwardError: null,
      // The form's "Every year" switch.
      customAwardEveryYear: false,
      // The custom award the form is editing (its key), or null when the
      // form is adding one.
      editingCustomAwardKey: null,
      // A person-type custom award's name search and per-film "More cast"
      // depth (customAwardPeople.js). Reset whenever a category opens.
      customPeopleQuery: '',
      customCastDepths: {},
      eligibleOptions: [], // For movie categories: simple array. For acting: movie-grouped array
      loadingOptions: false,
      showTrashIcon: false, // For Matt's category reset functionality
      nomineesBarStuck: false, // Sentinel scrolled off => bar is pinned
      // Where to put the list back on Back (report 2026-12-17): the category
      // you came from, and the list's scroll before you went in.
      returnCategoryKey: null,
      listScrollY: 0,
      awardsDataDirty: false, // User has edited this session; late data must not clobber
      awardsLoadFailed: false, // The saved awards could not be read (offline, nothing cached)
      saveTimer: null, // The pending debounced save, if any
      saveChain: null, // Saves run one after another, in the order they were made
      savesInFlight: 0,
      // Cache expensive operations per year/category
      optionsCache: {}, // Format: { "1994-bestActor": [{ movieId, movie, loadedCast, hasMore }] }
      // Cache TMDb person details across all categories
      personDetailsCache: {}, // Format: { "Tom Hanks": { gender, profile_path, etc. } }
      // In-flight request per actor name, so concurrent lookups for the same
      // person (now that the grids load in parallel) share one fetch instead
      // of racing — the caches above are only written AFTER the await.
      personDetailsInFlight: {}
    };
  },
  computed: {
    // "The Oscars" + 2026 reads as "The 2026 Oscars": the leading article
    // stays in front, the year slots between it and the name.
    awardHeading () {
      const name = this.awardNameWithThe || '';
      const leading = /^(the)\s+/i.exec(name);
      return leading
        ? `${leading[1]} ${this.currentYear} ${name.slice(leading[0].length)}`
        : `${name} ${this.currentYear}`;
    },
    // The awards load on their own, after the settings (since 2026-10-06).
    // Mocked stores without the field read as loaded.
    awardsLoading () {
      return this.$store.state.personalAwardsPending === true;
    },
    isMatt () {
      return this.$store.state.databaseTopKey === "mattgrosso-gmail-com" || !this.$store.state.databaseTopKey;
    },
    yearsEligibleForAwards () {
      try {
        if (!this.allEntriesWithFlatKeywordsAdded || !Array.isArray(this.allEntriesWithFlatKeywordsAdded)) {
          return [];
        }

        // Shared with Home's prompt gate and the /awards year strip, so the
        // threshold setting can't be honoured on one screen and hardcoded on
        // another (bug report 2026-08-22). Ascending there; most recent first
        // is what this list wants.
        const eligibleYears = yearsMeetingAwardsThreshold(
          this.allEntriesWithFlatKeywordsAdded,
          this.$store.state.settings
        ).slice().reverse();

        // Years that still want work: one rule with Home's gate and the icon
        // badge (awardsYearNeedsInput, report 2026-11-27).
        return eligibleYears.filter(year => {
          try {
            return awardsYearNeedsInput(year, this.$store.state.settings?.personalAwards?.[year], this.allEntriesWithFlatKeywordsAdded);
          } catch (error) {
            console.error('Error checking year eligibility:', year, error);
            ErrorLogService.error('Error checking year eligibility:', year, error);
            return false;
          }
        });
      } catch (error) {
        console.error('Error in yearsEligibleForAwards:', error);
        ErrorLogService.error('Error in yearsEligibleForAwards:', error);
        return [];
      }
    },
    // The standard fourteen plus whatever awards the user has invented for
    // THIS year (2026-08-20: "I can name an award whatever I want and then
    // assign it"). Custom ones are movie-type and carry no genre filter, so
    // every per-key helper below already answers correctly for them: not
    // disabled, no disabled reason, sorted by rating.
    categories () {
      return categoriesForYear({ customCategories: this.customCategories }).map(category => ({
        ...category,
        completed: this.isCategoryCompleted(category.key),
        disabled: this.isCategoryDisabled(category.key),
        disabledReason: this.getCategoryDisabledReason(category.key)
      }));
    },
    selectedCategoryIsCustom () {
      return isCustomAwardKey(this.selectedCategory);
    },
    // settings/everyYearAwards: awards a year started later opens with.
    everyYearAwards () {
      return this.$store.state.settings?.everyYearAwards || {};
    },
    selectedAwardIsEveryYear () {
      return isCustomAwardKey(this.selectedCategory) && Boolean(this.everyYearAwards[this.selectedCategory]);
    },
    everyYearNote () {
      return this.customAwardEveryYear
        ? 'Added to all your years, and to any you start later'
        : 'Only this year';
    },
    // Editing an award between a film and a person can't keep its picks
    // (a film nominee isn't a person). Said in the form, before Save.
    customAwardTypeWarning () {
      const key = this.editingCustomAwardKey;
      if (!key) return null;
      const stored = storedAwardType(this.customCategories[key]?.type);
      if (stored === this.customAwardType) return null;
      const picks = this.awardsData[key];
      const count = picks?.nominees?.length || 0;
      if (!count && !picks?.winner) return null;
      const nominees = count === 1 ? '1 nominee' : `${count} nominees`;
      return `Switching to ${this.customAwardType === 'person' ? 'a person' : 'a film'} clears this year's ${nominees}${picks?.winner ? ' and winner' : ''}.`;
    },
    totalCategories () {
      return this.categories.filter(cat => !cat.disabled).length;
    },
    completedCategories () {
      return this.categories.filter(cat => cat.completed && !cat.disabled).length;
    },
    newMoviesForCurrentYear () {
      // Get movies that weren't available when this year was last completed
      const existingAwards = this.$store.state.settings.personalAwards?.[this.currentYear];
      if (!existingAwards || !existingAwards.completed) {
        return []; // No previous completion or not completed yet
      }

      return this.getNewMoviesForYear(this.currentYear, existingAwards);
    },
    hasNewMovies () {
      return this.newMoviesForCurrentYear.length > 0;
    },
    // Same list as yearsEligibleForAwards now that both use the shared rule;
    // kept as a name because the year picker and the template read it.
    incompleteYears () {
      return this.yearsEligibleForAwards || [];
    },
    /**
     * Films rated for the prompt's year since its awards were last updated —
     * the number the "you've rated more films" wording quotes. Mirrors the
     * same check incompleteYears makes; 0 for a year that was never completed.
     */
    newFilmsSinceAwards () {
      const year = this.firstEligibleYear;
      const existing = this.$store.state.settings?.personalAwards?.[year];
      if (year == null || !existing?.lastUpdated) return 0;

      return (this.allEntriesWithFlatKeywordsAdded || []).filter((entry) => {
        const releaseDate = entry?.movie?.release_date;
        if (!releaseDate) return false;
        if (new Date(releaseDate).getFullYear() !== year) return false;
        const ratedAt = new Date(entry.ratings?.[0]?.date || releaseDate).getTime();
        return ratedAt > existing.lastUpdated;
      }).length;
    },
    // Wording matched to WHY this year is being offered (bug report) — a
    // first-time year, one part-way through, and one revisited because more
    // films were rated are three different messages.
    promptCopy () {
      const year = this.firstEligibleYear;
      const existing = this.$store.state.settings?.personalAwards?.[year];
      return awardsPromptCopy(year, existing, this.newFilmsSinceAwards);
    },
    firstEligibleYear () {
      try {
        const settings = this.$store.state.settings || {};
        return pickEligibleAwardsYear({
          incompleteYears: this.incompleteYears,
          personalAwards: settings.personalAwards,
          dailyAwardsYear: settings.dailyAwardsYear,
          dailyAwardsYearDate: settings.dailyAwardsYearDate,
          todayString: new Date().toDateString(),
          selectedYearProp: this.selectedYear
        });
      } catch (error) {
        console.error('Error in firstEligibleYear:', error);
        ErrorLogService.error('Error in firstEligibleYear:', error);
        return null;
      }
    },
    // The page header banner follows the year (feedback): the Best Picture
    // winner's backdrop, or the year's highest-rated movie until one is
    // crowned. Reactive, so crowning Best Picture swaps the banner live.
    yearBannerUrl () {
      if (!this.pageMode || this.currentYear == null) return null;

      const winner = this.awardsData?.bestPicture?.winner;
      let entry = (winner && winner.movie) ? winner : null;

      if (!entry) {
        const candidates = (this.allEntriesWithFlatKeywordsAdded || []).filter((candidate) => {
          if (!candidate?.movie?.release_date) return false;
          if (isShort(candidate.movie)) return false;
          return new Date(candidate.movie.release_date).getFullYear() === this.currentYear;
        });
        entry = candidates.reduce((best, candidate) => {
          if (!best) return candidate;
          return this.mostRecentRating(candidate).calculatedTotal > this.mostRecentRating(best).calculatedTotal
            ? candidate
            : best;
        }, null);
      }

      const backdrop = entry && (entry.customBackdropPath || entry.movie?.backdrop_path);
      return backdrop ? `https://image.tmdb.org/t/p/w500${backdrop}` : null;
    },
    // The criterion this category orders by, in the words the rating form
    // uses. getCategorySortKey already decides it; this only names it.
    // What a tap on a nominee does next, said plainly (the 2026-12-10 makeover).
    nomineesHint () {
      if (!this.selectedCategory) return '';
      const count = this.getCurrentNominees().length;
      if (!count) return 'None yet';
      const winner = this.getCategoryWinner(this.selectedCategory);
      return winner ? `Winner: ${winner}. Tap another to change it.` : 'Tap one to pick the winner.';
    },
    optionsTapHint () {
      const person = this.isActingCategory(this.selectedCategory) || this.isCustomPersonCategory(this.selectedCategory);
      return person ? 'Tap a person to nominate them.' : 'Tap a film to nominate it.';
    },
    sortCriterionLabel () {
      const key = this.getCategorySortKey(this.selectedCategory);
      const labels = {
        rating: 'Rating',
        direction: 'Direction',
        performance: 'Performance',
        story: 'Story',
        imagery: 'Imagery',
        soundtrack: 'Soundtrack'
      };
      return labels[key] || 'Rating';
    },
    // A person-type custom award's tiles, grouped by film. eligibleOptions
    // holds the whole pool (every billed actor); this is the part on screen.
    customPersonGroups () {
      if (!this.isCustomPersonCategory(this.selectedCategory)) return [];
      return visibleCustomAwardGroups(this.eligibleOptions, {
        query: this.customPeopleQuery,
        depths: this.customCastDepths,
        isNominee: (option) => this.isNominee(option)
      });
    },
    eligibleOptionsByMovie () {
      // Only return movie-grouped data for acting categories
      if (this.isActingCategory(this.selectedCategory)) {
        return this.eligibleOptions;
      }
      return [];
    }
  },
  watch: {
    // The page's year strip changes ?year=, which changes this prop on an
    // ALREADY-MOUNTED component — the route is the same, so nothing remounts
    // and openModal() never runs again. Without this, tapping a year did
    // nothing at all. Note it only reloads data; the modal never auto-closes.
    selectedYear (year) {
      if (year == null || year === this.currentYear) return;
      // Picks still waiting on the debounce belong to the year being left.
      this.flushPendingSave();
      this.currentYear = year;
      this.selectedCategory = null;
      this.optionsCache = {};
      this.initializeAwardsData();
    },
    // Lets the page highlight the right pill, including on a bare /awards
    // where the modal — not the URL — decides which year you land on.
    currentYear: {
      immediate: true,
      handler (year) {
        this.$emit('yearChanged', year);
      }
    },
    firstEligibleYear: {
      immediate: true,
      handler (newYear) {
        // Cold-boot recovery: on a direct load of /awards the modal opens
        // before the library/settings arrive, so openModal() snapshotted
        // currentYear as null and rendered an empty, year-less page that
        // never healed (live-reproduced after tapping the update banner's
        // Refresh on /awards). Once enough data exists to compute an
        // eligible year, adopt it and (re)read the saved awards.
        if (this.showModal && this.currentYear == null && newYear != null) {
          this.currentYear = newYear;
          this.initializeAwardsData();
        }

        this.persistDailyAwardsYear(newYear);
      }
    },
    // The pick held back while the awards were loading is saved once they
    // land, even when it turns out to be the same year.
    '$store.state.personalAwardsPending' (pending) {
      if (!pending) this.persistDailyAwardsYear(this.firstEligibleYear);
    },
    // Cold-boot recovery, part four (report 2026-10-12): the awards arrive
    // AFTER the settings, from the device copy and then the server, so the
    // settings watcher below had already read an empty year. Re-read each
    // time they land — but never over user edits already made.
    '$store.state.personalAwards' () {
      if (!this.showModal || this.currentYear == null) return;
      if (this.awardsDataDirty) return;
      this.initializeAwardsData();
    },
    selectedCategory () {
      // The sentinel lives in the detail pane; (re)bind whenever it
      // appears or goes away.
      this.$nextTick(() => this.setupStickyObserver());
    },
    // Cold-boot recovery, part two: with a year already known (e.g.
    // /awards?year=1997), the mount-time initializeAwardsData() ran against
    // not-yet-loaded settings and produced an empty slate. Re-read once
    // settings actually arrive — but never over user edits already made.
    '$store.state.settingsLoaded' (loaded) {
      if (!loaded || !this.showModal || this.currentYear == null) return;
      if (this.awardsDataDirty) return;
      this.initializeAwardsData();
    },
    yearBannerUrl: {
      immediate: true,
      handler (url) {
        if (url) this.$store.commit('setBannerUrl', url);
      }
    },
    // Cold-boot recovery, part three (live repro #2): when SETTINGS beat the
    // LIBRARY in, initializeAwardsData ran fine but every saved nominee
    // failed expandNomineeFromMinimal (movieIds can't resolve against an
    // empty library) and was silently filtered out — 0 nominees everywhere.
    // Re-expand when the library lands, unless the user has edited.
    'allEntriesWithFlatKeywordsAdded.length' (count, previous) {
      if (!count || previous) return;
      if (!this.showModal || this.currentYear == null) return;
      if (this.awardsDataDirty) return;
      this.initializeAwardsData();
    }
  },
  mounted () {
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('pagehide', this.flushPendingSave);
    if (this.awardsLoading) this.loadSavedAwards();
    if (this.autoOpen) {
      this.openModal();
      // Reset forced state so it doesn't re-trigger on next visit
      this.$store.dispatch('writeDurably', { path: 'settings/awardsPromptState', value: null });
    }
  },
  beforeUnmount () {
    this.flushPendingSave();
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pagehide', this.flushPendingSave);
    this.teardownStickyObserver();
  },
  methods: {
    // Joins the store's one shared read. False means the awards could not be
    // read and nothing is cached, so the page offers a retry instead of
    // spinning forever.
    async loadSavedAwards () {
      this.awardsLoadFailed = false;
      const ready = await this.$store.dispatch('ensurePersonalAwards');
      if (ready === false && this.awardsLoading) this.awardsLoadFailed = true;
    },
    // Every pick saves itself shortly after the tap; it used to wait for
    // Back, so picks made inside a category were lost if the app was closed
    // or left from there.
    scheduleSave () {
      if (this.awardsLoading) return;
      if (this.saveTimer) clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        this.saveTimer = null;
        this.saveCurrentState();
      }, AWARDS_SAVE_DELAY_MS);
    },
    flushPendingSave () {
      if (!this.saveTimer) return;
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      this.saveCurrentState();
    },
    // A backgrounded PWA runs no timers, so a save still waiting when the
    // phone goes in a pocket goes now.
    onVisibilityChange () {
      if (document.visibilityState === 'hidden') this.flushPendingSave();
    },
    // Persist the daily selection so the banner and openModal() agree on the same year.
    // Skip when an explicit selectedYear prop is in play (Resume/Edit actions own that state).
    persistDailyAwardsYear (newYear) {
      if (this.selectedYear != null) return;
      if (newYear == null) return;
      // Picked before the awards loaded, every year looks untouched — that
      // pick is wrong and must not become today's (report 2026-10-11).
      if (this.$store.state.personalAwardsPending) return;

      const settings = this.$store.state.settings || {};
      const today = new Date().toDateString();
      const alreadyPersisted =
        settings.dailyAwardsYear === newYear && settings.dailyAwardsYearDate === today;
      if (alreadyPersisted) return;

      try {
        this.$store.dispatch('writeDurably', { path: 'settings/dailyAwardsYear', value: newYear });
        this.$store.dispatch('writeDurably', { path: 'settings/dailyAwardsYearDate', value: today });
      } catch (error) {
        console.error('Error persisting daily awards selection:', error);
        ErrorLogService.error('Error persisting daily awards selection:', error);
      }
    },
    setupStickyObserver () {
      this.teardownStickyObserver();
      const sentinel = this.$refs.stickySentinel;
      if (!sentinel || typeof IntersectionObserver === 'undefined') return; // jsdom
      this.stickyObserver = new IntersectionObserver(([entry]) => {
        this.nomineesBarStuck = !entry.isIntersecting;
      });
      this.stickyObserver.observe(sentinel);
    },
    teardownStickyObserver () {
      if (this.stickyObserver) {
        this.stickyObserver.disconnect();
        this.stickyObserver = null;
      }
      this.nomineesBarStuck = false;
    },
    markCategoryAsNoNominees () {
      this.awardsDataDirty = true;
      // Mark category as having no worthy nominees for now
      if (!this.awardsData[this.selectedCategory]) {
        this.awardsData[this.selectedCategory] = {};
      }

      this.awardsData[this.selectedCategory].nominees = [];
      this.awardsData[this.selectedCategory].winner = null;
      this.awardsData[this.selectedCategory].noNominees = true; // Special flag
      this.scheduleSave();

      // Navigate back to category grid to show updated status
      this.selectedCategory = null;
    },

    resetCategory () {
      this.awardsDataDirty = true;
      if (this.awardsData[this.selectedCategory]) {
        this.awardsData[this.selectedCategory].nominees = [];
        this.awardsData[this.selectedCategory].winner = null;
        this.awardsData[this.selectedCategory].noNominees = false;
      }

      // Save the reset
      this.saveCurrentState();
    },

    resetYear () {
      if (!confirm(`Reset ALL awards data for ${this.currentYear}? This cannot be undone.`)) return;
      this.awardsDataDirty = true;

      // Clear all awards data for this year
      this.awardsData = {};

      // Navigate back to category grid
      this.selectedCategory = null;

      // Save the reset
      this.saveCurrentState();
    },
    onCategoryTileClick (category) {
      if (category.disabled) return;
      this.showTrashIcon = false;
      this.returnCategoryKey = category.key;
      this.listScrollY = window.scrollY || 0;
      this.selectCategory(category.key);
      // Belt-and-braces: the track must never be natively scrolled — the
      // transform owns all horizontal motion.
      if (this.$refs.awardsSlider) this.$refs.awardsSlider.scrollLeft = 0;
      // Vertical reset only. NEVER scrollIntoView here: the detail starts
      // one pane to the right, and scrollIntoView horizontally scrolls the
      // slider's overflow-hidden track to reach it — which then stacks
      // with the transform's own slide and overshoots by a full screen
      // (the reported "content is off the left" bug).
      window.scrollTo({ top: 0, behavior: 'instant' });
    },
    // Back from a category: the row you came from sits at the top of the
    // screen, just under anything pinned there. Worked out by hand and
    // scrolled with scrollWindowTo — never scrollIntoView, which also
    // scrolls the slider sideways (see onCategoryTileClick). A row that is
    // gone (a removed custom award) puts the list back where it was.
    restoreListScroll () {
      if (this.selectedCategory) return;
      const key = this.returnCategoryKey;
      const slider = this.$refs.awardsSlider;
      const row = key && slider && slider.querySelector
        ? Array.from(slider.querySelectorAll('[data-category-key]')).find(el => el.dataset.categoryKey === key)
        : null;
      const strip = document.querySelector('.top-strip');
      const stripRect = strip ? strip.getBoundingClientRect() : null;
      const pinnedBottom = stripRect && stripRect.height > 0 && stripRect.top <= 0 ? stripRect.bottom : 0;
      const doc = document.documentElement;
      const maxScroll = (doc.scrollHeight || 0) - (window.innerHeight || 0);
      scrollWindowTo(awardsReturnScrollTop({
        rowTop: row ? row.getBoundingClientRect().top : null,
        scrollY: window.scrollY || 0,
        pinnedBottom,
        fallback: this.listScrollY,
        maxScroll: maxScroll > 0 ? maxScroll : Infinity
      }));
    },
    // The hidden-ness is the safety: the trash only exists after the
    // unadvertised heading tap, so its own tap clears directly (matching
    // the original secret's behavior).
    toggleTrashReveal () {
      if (!this.isMatt) return;
      this.showTrashIcon = !this.showTrashIcon;
    },
    onTrashTap () {
      this.showTrashIcon = false;
      this.resetCategory();
    },
    async backToCategories () {
      if (this.$refs.awardsSlider) this.$refs.awardsSlider.scrollLeft = 0;
      this.selectedCategory = null;
      this.showTrashIcon = false; // Reset trash icon when going back
      if (this.editingCustomAwardKey) this.cancelCustomAward();
      this.$nextTick(() => this.restoreListScroll());

      // Queue save in background - store handles deduplication and sequencing
      setTimeout(() => {
        this.saveCurrentState()
      }, 0);
    },
    async completeYearAndClose () {
      try {
        this.completingYear = true; // Set flag to prevent further saves
        // Record completion date. The date string is what every existing
        // account carries; the timestamp beside it is what the prompt quota
        // actually spaces on now (see promptQuota.js), so both get written.
        await this.$store.dispatch('writeDurably', {
          path: 'settings/lastAwardCompletionDate',
          value: new Date().toDateString()
        });
        await this.$store.dispatch('writeDurably', {
          path: 'settings/lastAwardsPromptAt',
          value: Date.now()
        });

        // Clear daily selection
        await this.$store.dispatch('writeDurably', {
          path: 'settings/dailyAwardsYear',
          value: null
        });

        // Before completing, ensure all disabled categories are marked as noNominees
        this.ensureDisabledCategoriesMarked();

        // Temporarily allow save during completion by clearing the flag
        this.completingYear = false;

        // Save state first, then close modal — the ONE place a year is
        // ever marked completed.
        await this.saveCurrentState(true);

        // Restore the completing flag and close modal
        this.completingYear = true;
        this.closeModal();
      } catch (error) {
        console.error('🚨 COMPLETE YEAR FAILED:', error.message);
        ErrorLogService.error('Error completing year:', error);
        // Still close even if save fails
        this.closeModal();
      } finally {
        this.savingState = false;
      }
    },
    openModal () {
      if (this.navigateOnOpen) {
        const year = this.selectedYear || this.firstEligibleYear;
        this.$router.push({ path: '/awards', query: year != null ? { year } : {} });
        return;
      }
      try {
        this.showModal = true;
        // firstEligibleYear already accounts for dailyAwardsYear and selectedYear prop,
        // so use it directly to guarantee the modal opens on the same year shown in the banner.
        this.currentYear = this.selectedYear || this.firstEligibleYear;
        this.initializeAwardsData();

        // Clear options cache for new session
        this.optionsCache = {};
        this.personDetailsCache = {};

        // Clear the retired per-year person entries (see cleanupLocalStorageCache)
        this.cleanupLocalStorageCache();
      } catch (error) {
        console.error('🚨 MODAL OPEN FAILED:', error.message);
        ErrorLogService.error('Error opening Personal Awards modal:', error);
      }
    },
    closeModal () {
      this.flushPendingSave();
      if (this.pageMode) this.$emit('closed');
      try {
        this.showModal = false;
        this.selectedCategory = null;
        // Don't clear awardsData if we're in the middle of saving (completing)
        if (!this.savingState) {
          this.awardsData = {};
        }

        this.eligibleOptions = [];
      } catch (error) {
        console.error('🚨 MODAL CLOSE FAILED:', error.message);
        ErrorLogService.error('Error closing Personal Awards modal:', error);
      }
    },
    async saveCurrentState (explicitComplete = false) {
      if (this.saveTimer) {
        clearTimeout(this.saveTimer);
        this.saveTimer = null;
      }
      // No saves after completion starts (completeYearAndClose lifts this
      // for its own one).
      if (this.completingYear) return;
      // Before the saved awards load this page holds an empty year, and
      // saving it would write that empty year over the real one.
      if (this.awardsLoading) return;

      let awardsEntry;
      try {
        awardsEntry = this.buildAwardsEntry(explicitComplete);
      } catch (error) {
        console.error('🚨 SAVE PREPARATION FAILED:', error.message);
        ErrorLogService.error('Error saving Personal Awards state:', error);
        return;
      }
      const year = String(this.currentYear);

      // writeDurably (not setDBValue, everywhere in this component) - bug
      // report: personal awards changes should work offline and sync once
      // back online, same as ratings/stickiness/tiebreak. Commits locally
      // first (via applyDbPathLocally) so awardsData/this.$store.state
      // reflects the save immediately regardless of connectivity, then
      // durably queues before attempting the network write. See
      // CLAUDE.md's Offline Support Extension section.
      // The awards live at <topKey>/personalAwards (own node, stamped) since
      // 2026-10-06; in memory they are still settings.personalAwards.
      // Each save carries the picks as they were when it was made, and
      // they run in order, so a save made mid-write is never dropped (it
      // used to be: a second save during the first simply returned).
      this.savesInFlight += 1;
      this.savingState = true;
      const run = (this.saveChain || Promise.resolve())
        .then(() => this.$store.dispatch('savePersonalAwards', { path: year, value: awardsEntry }));
      this.saveChain = run.catch(() => {});
      try {
        await run;
      } catch (error) {
        console.error('🚨 SAVE FAILED:', error.message);
        ErrorLogService.error('Error saving Personal Awards state:', error);
      } finally {
        this.savesInFlight -= 1;
        if (!this.savesInFlight) this.savingState = false;
      }
    },
    buildAwardsEntry (explicitComplete) {
      const existingData = this.$store.state.settings.personalAwards?.[this.currentYear];
      const isNowComplete = explicitComplete || Boolean(existingData?.completed);

      let movieIds = null;
      if (explicitComplete) {
        // The completion snapshot: what was available when the user
        // declared the year done.
        const moviesForYear = this.getMoviesForYear();
        movieIds = moviesForYear.map(entry => entry?.movie?.id).filter(id => id);
      } else if (existingData?.availableMovieIds) {
        // Intermediate save on a completed year: preserve the snapshot.
        movieIds = existingData.availableMovieIds;
      }

      // Create minimal data structure by removing huge movie objects
      const cleanedCategories = {};
      Object.keys(this.awardsData).forEach(key => {
        const categoryData = this.awardsData[key];
        if (categoryData) {
          cleanedCategories[key] = {
            nominees: (categoryData.nominees || []).map(nominee => this.convertNomineeToMinimal(nominee)).filter(n => n),
            winner: categoryData.winner ? this.convertNomineeToMinimal(categoryData.winner) : null,
            noNominees: categoryData.noNominees || false
          };
        }
      });

      const awardsEntry = {
        completed: isNowComplete,
        lastUpdated: Date.now(),
        categories: cleanedCategories
      };
      // Only when there are some: writing an empty object would have
      // Firebase delete the key anyway, and every year carrying an
      // explicit `customCategories: {}` is noise in the stored shape.
      if (Object.keys(this.customCategories).length) {
        awardsEntry.customCategories = { ...this.customCategories };
      }
      if (movieIds) {
        awardsEntry.availableMovieIds = movieIds;
      }

      return awardsEntry;
    },
    // Best International Feature needs each film's production countries. Films
    // rated before AddRating kept them (a handful) are fetched the first time
    // their year opens and written back, so the gate can judge every film.
    async backfillCountriesForYear () {
      try {
        const subset = {};
        this.getMoviesForYear().forEach((entry) => {
          if (entry?.dbKey && !countriesKnown(entry.movie)) subset[entry.dbKey] = entry;
        });
        if (!Object.keys(subset).length) return;
        await backfillProductionCountries(subset, async (batch) => {
          const entries = [];
          const updates = {};
          batch.forEach((item) => {
            const existing = this.$store.state.movieLog?.[item.dbKey];
            if (!existing) return;
            entries.push({ key: item.dbKey, value: { ...existing, movie: { ...existing.movie, ...item.countries } } });
            Object.entries(item.countries).forEach(([field, value]) => { updates[`movieLog/${item.dbKey}/movie/${field}`] = value; });
          });
          if (entries.length) this.$store.commit('setMovieLogEntries', entries);
          if (Object.keys(updates).length) await this.$store.dispatch('updateDatabaseEntriesNow', updates);
        });
        this.optionsCache = {};
      } catch (error) {
        console.error('Could not fill in production countries for the awards year:', error);
      }
    },
    initializeAwardsData () {
      this.backfillCountriesForYear();
      try {
        const existingAwards = this.$store.state.settings.personalAwards?.[this.currentYear];
        // Read before the categories branch below: a year can have an award
        // invented but not yet assigned, which leaves customCategories set
        // and `categories` empty.
        // A year never started also takes the every-year awards.
        this.customCategories = customCategoriesOnOpen(existingAwards, this.everyYearAwards);
        if (existingAwards && existingAwards.categories) {
          // Expand minimal nominees back to full objects for display
          this.awardsData = {};
          Object.keys(existingAwards.categories).forEach(categoryKey => {
            const categoryData = existingAwards.categories[categoryKey];
            this.awardsData[categoryKey] = {
              nominees: (categoryData.nominees || [])
                .map(nominee => this.expandNomineeFromMinimal(nominee))
                .filter(nominee => nominee !== null), // Remove any that couldn't be expanded
              winner: categoryData.winner ? this.expandNomineeFromMinimal(categoryData.winner) : null,
              noNominees: categoryData.noNominees || false
            };
          });
        } else {
          this.awardsData = {};
        }
      } catch (error) {
        console.error('🚨 INIT FAILED:', error.message);
        ErrorLogService.error('Error initializing awards data:', error);
        this.awardsData = {};
        this.customCategories = {};
      }
      this.awardsDataDirty = false;
    },
    async selectCategory (categoryKey) {
      if (this.editingCustomAwardKey && this.editingCustomAwardKey !== categoryKey) this.cancelCustomAward();
      this.selectedCategory = categoryKey;
      this.customPeopleQuery = '';
      this.customCastDepths = {};
      this.showTrashIcon = false; // Reset trash icon when changing categories
      this.loadingOptions = true;
      try {
        this.eligibleOptions = await this.getEligibleOptionsByMovie();

        // Auto-detect empty categories and manage noNominees flag
        this.updateNoNomineesFlag(categoryKey);
      } catch (error) {
        ErrorLogService.error('Error fetching eligible options:', error);
        this.eligibleOptions = []; // Fallback to empty array

        // Still check for empty category even on error
        this.updateNoNomineesFlag(categoryKey);
      } finally {
        this.loadingOptions = false;
      }
    },
    // The banner behind a film in "watched since you last nominated": its own
    // chosen backdrop if it has one, else TMDB's; null when there is neither.
    newMovieBanner (entry) {
      const path = entry && (entry.customBackdropPath || entry.movie?.backdrop_path);
      return path ? `https://image.tmdb.org/t/p/w780${path}` : null;
    },
    getCurrentCategoryName () {
      const category = this.categories.find(cat => cat.key === this.selectedCategory);
      return category ? category.name : '';
    },
    // --- Custom awards -----------------------------------------------------
    //
    // 2026-08-20: "I could add custom awards... name an award whatever I want
    // and then assign it. So I can basically hand out honorary awards."
    openCustomAwardForm () {
      this.editingCustomAwardKey = null;
      this.addingCustomAward = true;
      this.customAwardName = '';
      this.customAwardType = 'movie';
      this.customAwardEveryYear = false;
      this.customAwardError = null;
      // The input renders on this tick; focusing it saves a second tap on a
      // phone, where the keyboard is the slow part.
      this.$nextTick(() => this.$refs.customAwardForm?.focus?.());
    },
    cancelCustomAward () {
      this.addingCustomAward = false;
      this.editingCustomAwardKey = null;
      this.customAwardName = '';
      this.customAwardType = 'movie';
      this.customAwardEveryYear = false;
      this.customAwardError = null;
    },
    // Opens the add form filled in with the award that's open.
    openEditCustomAward () {
      const key = this.selectedCategory;
      const award = this.customCategories[key];
      if (!isCustomAwardKey(key) || !award) return;
      this.addingCustomAward = false;
      this.editingCustomAwardKey = key;
      this.customAwardName = award.name || '';
      this.customAwardType = storedAwardType(award.type);
      this.customAwardEveryYear = Boolean(this.everyYearAwards[key]);
      this.customAwardError = null;
      this.$nextTick(() => this.$refs.customAwardEditForm?.focus?.());
    },
    /**
     * Save an edit. The key never changes (it is what holds the picks and the
     * award's history across years); the name, film/person and Every year do.
     */
    async saveCustomAwardEdit () {
      const key = this.editingCustomAwardKey;
      const current = this.customCategories[key];
      if (!key || !current) return this.cancelCustomAward();
      const name = this.customAwardName.trim();
      if (!customAwardKey(name)) {
        this.customAwardError = 'Give the award a name.';
        return;
      }
      const clash = this.categories.find((category) => category.key !== key && category.name.toLowerCase() === name.toLowerCase());
      if (clash) {
        this.customAwardError = clash.custom
          ? 'You already have an award called that this year.'
          : 'That is already one of the categories.';
        return;
      }

      const type = this.customAwardType;
      const typeChanged = storedAwardType(current.type) !== type;
      const wasEveryYear = Boolean(this.everyYearAwards[key]);
      const everyYear = this.customAwardEveryYear;
      const award = { ...current, name, type };

      this.customCategories = { ...this.customCategories, [key]: award };
      if (typeChanged && this.awardsData[key]) {
        const remainingAwards = { ...this.awardsData };
        delete remainingAwards[key];
        this.awardsData = remainingAwards;
      }
      this.awardsDataDirty = true;
      this.cancelCustomAward();
      await this.saveCurrentState();

      try {
        if (everyYear) {
          // Renamed in every year that has it, and onto the list a year
          // started later opens with; years without it get it too when the
          // switch was only now turned on.
          const edits = customAwardEditsForYears(this.$store.state.settings?.personalAwards, key, { name, type, except: this.currentYear });
          if (Object.keys(edits).length) await this.$store.dispatch('addAwardToYears', { key, valuesByYear: edits });
          if (wasEveryYear) {
            await this.$store.dispatch('writeDurably', {
              path: `settings/everyYearAwards/${key}`,
              value: { name, type, createdAt: Number(current.createdAt) || Date.now() }
            });
          } else {
            await this.addAwardToEveryYear(key, award);
          }
        } else if (wasEveryYear) {
          await this.$store.dispatch('writeDurably', { path: `settings/everyYearAwards/${key}`, value: null });
        }
      } catch (error) {
        ErrorLogService.error('Error saving an award edit to other years:', error);
      }
      // The film/person pool differs entirely, so the grid is rebuilt.
      if (typeChanged) {
        delete this.optionsCache[`${this.currentYear}-${key}`];
        await this.selectCategory(key);
      }
    },
    async addCustomAward () {
      const name = this.customAwardName.trim();
      const key = customAwardKey(name);

      // A name of pure punctuation slugs to nothing, which would otherwise be
      // stored under a bare "custom-" prefix.
      if (!key) {
        this.customAwardError = 'Give the award a name.';
        return;
      }
      // Same name, same key (that is what lets a repeated award aggregate
      // across years) — so within ONE year a duplicate would silently
      // overwrite the first. Refuse instead.
      // With "Every year" on, an award this year already has is simply
      // spread to the others (this year's picks stay as they are).
      const alreadyThisYear = Boolean(this.customCategories[key]);
      if (alreadyThisYear && !this.customAwardEveryYear) {
        this.customAwardError = 'You already have an award called that this year.';
        return;
      }
      if (this.categories.some((category) => category.key !== key && category.name.toLowerCase() === name.toLowerCase())) {
        this.customAwardError = 'That is already one of the categories.';
        return;
      }

      const award = alreadyThisYear
        ? this.customCategories[key]
        : { name, type: this.customAwardType, createdAt: Date.now() };
      const everyYear = this.customAwardEveryYear;
      if (!alreadyThisYear) {
        this.customCategories = { ...this.customCategories, [key]: award };
        this.awardsDataDirty = true;
      }
      this.cancelCustomAward();
      // Persist before drilling in: an award you invented and then lost to a
      // reload would be worse than not offering it.
      if (!alreadyThisYear) await this.saveCurrentState();
      if (everyYear) await this.addAwardToEveryYear(key, award);
      await this.selectCategory(key);
    },
    /**
     * The "Every year" half of adding an award: a leaf write into every
     * other year with a record (a year that already has one under this key
     * keeps it), and onto the list a year started later opens with. Nothing
     * else in those years changes, so a finished year stays finished.
     */
    async addAwardToEveryYear (key, award) {
      const value = { name: award.name, type: storedAwardType(award.type), createdAt: Number(award.createdAt) || Date.now() };
      const years = yearsToReceiveAward(this.$store.state.settings?.personalAwards, key, { except: this.currentYear });
      try {
        await this.$store.dispatch('writeDurably', { path: `settings/everyYearAwards/${key}`, value });
        await this.$store.dispatch('addAwardToYears', { years, key, value });
      } catch (error) {
        ErrorLogService.error('Error adding an award to every year:', error);
      }
    },
    /** Keep the award in the years that have it; just stop adding it to new ones. */
    async stopAwardEveryYear () {
      const key = this.selectedCategory;
      if (!isCustomAwardKey(key)) return;
      try {
        await this.$store.dispatch('writeDurably', { path: `settings/everyYearAwards/${key}`, value: null });
      } catch (error) {
        ErrorLogService.error('Error stopping an every-year award:', error);
      }
    },
    /**
     * Remove an invented award, and everything it was holding.
     *
     * Offered from inside the award rather than as an × on its row: the rows
     * are <button>s, and a button inside a button is invalid markup that
     * behaves differently across browsers.
     */
    async removeCustomAward () {
      const key = this.selectedCategory;
      if (!isCustomAwardKey(key)) return;

      this.awardsDataDirty = true;
      const remaining = { ...this.customCategories };
      delete remaining[key];
      this.customCategories = remaining;

      // Its nominees and winner go with it — leaving them orphaned under a
      // key nothing lists any more would keep the award alive in the Trophy
      // Case and in every winner's award history.
      const remainingAwards = { ...this.awardsData };
      delete remainingAwards[key];
      this.awardsData = remainingAwards;

      this.backToCategories();
      await this.saveCurrentState();
    },
    updateNoNomineesFlag (categoryKey) {
      // Safely manage the noNominees flag based on available options and existing nominees
      try {
        // Initialize category data if it doesn't exist
        if (!this.awardsData[categoryKey]) {
          this.awardsData[categoryKey] = { nominees: [], winner: null };
        }

        const categoryData = this.awardsData[categoryKey];
        const hasEligibleOptions = this.eligibleOptions && this.eligibleOptions.length > 0;
        const hasExistingNominees = categoryData.nominees && categoryData.nominees.length > 0;

        if (!hasEligibleOptions && !hasExistingNominees) {
          // No eligible options AND no existing nominees = auto-set noNominees to true
          if (!categoryData.noNominees) {
            categoryData.noNominees = true;
          }
        } else if (hasExistingNominees && categoryData.noNominees) {
          // Has nominees but noNominees is still true = clear the flag
          categoryData.noNominees = false;
        }
        // If there are eligible options but no nominees yet, leave noNominees as-is (user can choose)
      } catch (error) {
        console.error('🚨 Error updating noNominees flag:', error);
        ErrorLogService.error('Error updating noNominees flag:', error);
      }
    },
    ensureDisabledCategoriesMarked () {
      // Check all categories and mark disabled ones as noNominees during completion
      try {
        this.categories.forEach(category => {
          if (this.isCategoryDisabled(category.key)) {
            // Initialize category data if it doesn't exist
            if (!this.awardsData[category.key]) {
              this.awardsData[category.key] = { nominees: [], winner: null };
            }

            const categoryData = this.awardsData[category.key];

            // Only set noNominees if it's not already set and there are no nominees
            if (!categoryData.noNominees && (!categoryData.nominees || categoryData.nominees.length === 0)) {
              categoryData.noNominees = true;
            }
          }
        });
      } catch (error) {
        console.error('🚨 Error marking disabled categories:', error);
        ErrorLogService.error('Error marking disabled categories:', error);
      }
    },
    isCategoryCompleted (categoryKey) {
      const categoryData = this.awardsData[categoryKey];
      // Category is complete if it has nominees + winner OR is marked as no nominees
      return (categoryData && categoryData.nominees?.length > 0 && categoryData.winner) ||
             (categoryData && categoryData.noNominees === true);
    },
    // A gated category (animated, documentary, international) is disabled for
    // a year with nothing eligible; every other category is never disabled.
    isCategoryDisabled (categoryKey) {
      if (!GATED_CATEGORIES.includes(categoryKey)) return false;
      return entriesEligibleFor(categoryKey, this.getMoviesForYear()).length === 0;
    },
    getCategoryDisabledReason (categoryKey) {
      return this.isCategoryDisabled(categoryKey) ? disabledReasonFor(categoryKey) : null;
    },
    getMoviesForYear () {
      try {
        if (!this.allEntriesWithFlatKeywordsAdded || !Array.isArray(this.allEntriesWithFlatKeywordsAdded)) {
          return [];
        }

        return this.allEntriesWithFlatKeywordsAdded.filter(entry => {
          try {
            if (!entry || !entry.movie || !entry.movie.release_date) {
              return false;
            }
            const yearMatch = new Date(entry.movie.release_date).getFullYear() === this.currentYear;
            const notShort = !entry.movie.runtime || entry.movie.runtime > 40; // Exclude shorts
            return yearMatch && notShort;
          } catch (error) {
            console.error('Error processing movie entry:', entry, error);
            ErrorLogService.error('Error processing movie entry:', entry, error);
            return false;
          }
        });
      } catch (error) {
        console.error('Error in getMoviesForYear:', error);
        ErrorLogService.error('Error in getMoviesForYear:', error);
        return [];
      }
    },
    async getEligibleOptions () {
      // Check cache first
      const cacheKey = `${this.currentYear}-${this.selectedCategory}`;
      if (this.optionsCache[cacheKey]) {
        return this.optionsCache[cacheKey];
      }

      const category = this.categories.find(cat => cat.key === this.selectedCategory);
      if (!category) {
        return [];
      }

      // Genre and country gates (awardEligibility.js); other categories see every film.
      const moviesForYear = entriesEligibleFor(this.selectedCategory, this.getMoviesForYear());

      let options;
      if (category.type === 'movie') {
        options = moviesForYear;
      } else {
        // For person categories, extract people and filter by gender via API
        const allPeople = this.extractPeopleFromMovies(moviesForYear, this.selectedCategory);
        options = await this.filterPeopleByGender(allPeople);
      }

      // Sort by relevant rating category
      const sortedOptions = this.sortOptionsByRelevantRating(options, this.selectedCategory);

      // Cache the results to avoid expensive recomputation
      this.optionsCache[cacheKey] = sortedOptions;

      return sortedOptions;
    },
    async getEligibleOptionsByMovie () {
      // Check cache first
      const cacheKey = `${this.currentYear}-${this.selectedCategory}`;
      if (this.optionsCache[cacheKey]) {
        // For cached data, show all immediately (no API calls needed)
        return this.optionsCache[cacheKey];
      }

      const category = this.categories.find(cat => cat.key === this.selectedCategory);
      if (!category) {
        return {};
      }

      // Genre and country gates (awardEligibility.js); other categories see every film.
      const moviesForYear = entriesEligibleFor(this.selectedCategory, this.getMoviesForYear());

      // A person-type CUSTOM award returns a flat list of people, not the
      // movie-grouped shape below — that grouping exists for the acting grid,
      // with its per-movie "load more cast". These render in the simple grid,
      // each person over the poster of the film they did it on, exactly like
      // Best Director.
      if (isCustomAwardKey(this.selectedCategory) && category.type === 'person') {
        const people = this.extractCustomAwardPeople(moviesForYear);
        const sortedPeople = this.sortOptionsByRelevantRating(people, this.selectedCategory);
        this.optionsCache[cacheKey] = sortedPeople;
        return sortedPeople;
      }

      if (category.type === 'movie') {
        // For movie categories, use simple array (like old system)
        const sortedMovies = this.sortOptionsByRelevantRating(moviesForYear, this.selectedCategory);

        // Cache and return simple array
        this.optionsCache[cacheKey] = sortedMovies;
        return sortedMovies;
      } else {
        // For acting categories, use movie-grouped approach
        const optionsByMovie = await this.extractAndGroupPeopleByMovie(moviesForYear, this.selectedCategory);

        // Sort movies by their performance rating (same as old system)
        // First create array of movie entries for sorting
        const movieEntries = Object.keys(optionsByMovie).map(movieId => {
          const movieEntry = moviesForYear.find(entry => String(entry.movie.id) === movieId);
          return { movieId, movieEntry };
        }).filter(item => item.movieEntry);

        // Sort movie entries using the same logic as old system
        const sortCriteria = this.getCategorySortKey(this.selectedCategory);
        movieEntries.sort((a, b) => {
          return this.sortResultsLikeMainApp(a.movieEntry, b.movieEntry, sortCriteria);
        });

        // Convert to array to preserve sort order. The score each film was
        // ordered by rides along: the entry is in hand right here, and the
        // header shows it so the ordering is visible rather than looking
        // arbitrary (bug report, 2026-08-21).
        const scoreFor = (movieEntry) => {
          const rating = this.mostRecentRating(movieEntry);
          const raw = sortCriteria === 'rating' ? rating.calculatedTotal : rating[sortCriteria];
          const numeric = Number(raw);
          return Number.isFinite(numeric) ? numeric : null;
        };
        const sortedMovieArray = movieEntries.map(({ movieId, movieEntry }) => ({
          movieId,
          sortScore: scoreFor(movieEntry),
          ...optionsByMovie[movieId]
        }));

        // Cache the results
        this.optionsCache[cacheKey] = sortedMovieArray;

        return sortedMovieArray;
      }
    },
    async extractAndGroupPeopleByMovie (movies, categoryKey) {
      const isActress = categoryKey.includes('Actress');
      const movieGroups = {};

      // Group cast members by movie
      movies.forEach(entry => {
        if (categoryKey === 'bestDirector') {
          const crew = entry.movie.crew || [];
          const directors = crew.filter(person => person.job === 'Director');

          if (directors.length > 0) {
            const directorNames = directors.map(d => d.name);
            movieGroups[entry.movie.id] = {
              movie: entry.movie,
              allCast: [{
                id: `directors-${entry.movie.id}`,
                name: directorNames.join(' & '),
                directors,
                movie: entry.movie,
                movieId: entry.movie.id
              }],
              loadedCast: [],
              hasMore: false,
              isLoading: false
            };
          }
        } else if (categoryKey.includes('Actor') || categoryKey.includes('Actress')) {
          const cast = entry.movie.cast || [];

          // Use full cast list - no artificial limits
          const eligibleCast = cast.map((person, index) => {
            return {
              id: person.id || person.name, // Use name as fallback for grouping
              name: person.name,
              character: person.character,
              movie: entry.movie,
              movieId: entry.movie.id,
              castPosition: index,
              isActress,
              needsGenderCheck: true
            };
          });

          if (eligibleCast.length > 0) {
            movieGroups[entry.movie.id] = {
              movie: entry.movie,
              allCast: eligibleCast,
              loadedCast: [],
              processedIndex: 0, // Track how far into allCast we've processed
              hasMore: eligibleCast.length > 0,
              isLoading: false
            };
          }
        }
      });

      // Load initial cast for each movie (3 people per movie). Movies load
      // CONCURRENTLY through a small worker pool — bug report: "when I'm
      // nominating people... it takes a long time to load the actors." This
      // used to be one movie at a time, each awaiting one person at a time:
      // ~30 movies × 3+ lookups = 90+ back-to-back TMDB round trips, tens
      // of seconds on a phone. Six movies × a 3-person batch keeps peak
      // concurrency around 18 requests, well inside TMDB's limits.
      const movieIds = Object.keys(movieGroups);
      const CONCURRENT_MOVIES = 6;
      let nextMovieIndex = 0;

      const loadInitialCastForMovie = async (movieGroup) => {
        // Load people in batches until we get 3 valid ones (accounting for gender filtering)
        const processedCast = [];
        let currentIndex = 0;

        while (processedCast.length < 3 && currentIndex < movieGroup.allCast.length) {
          const batchSize = 3;
          const castBatch = movieGroup.allCast.slice(currentIndex, currentIndex + batchSize);
          if (castBatch.length === 0) break;

          const filteredBatch = await this.filterCastMembersByGender(castBatch);
          processedCast.push(...filteredBatch);
          currentIndex += batchSize;
        }

        movieGroup.loadedCast = processedCast.slice(0, 3); // Show first 3 valid people
        movieGroup.processedIndex = currentIndex;
        movieGroup.hasMore = currentIndex < movieGroup.allCast.length;
      };

      const workers = Array.from({ length: Math.min(CONCURRENT_MOVIES, movieIds.length) }, async () => {
        while (nextMovieIndex < movieIds.length) {
          const movieGroup = movieGroups[movieIds[nextMovieIndex++]];
          if (movieGroup.allCast.length > 0) {
            await loadInitialCastForMovie(movieGroup);
          }
        }
      });
      await Promise.all(workers);

      // Always surface already-nominated cast members, even when they sit deeper
      // in the cast than the initial 3 loaded above. They were explicitly chosen
      // by the user, so include them regardless of the gender heuristic — we only
      // fetch details for the profile image. Without this a saved nominee shows in
      // the top "Current Nominees" gallery but has no tile in the grid to light up.
      const categoryData = this.awardsData[categoryKey];
      const roleKeyFor = (person) => `${personNomineeKey(person)}-${person.movieId}`;
      const nominatedKeys = new Set(
        (categoryData && categoryData.nominees ? categoryData.nominees : [])
          .map(roleKeyFor)
      );

      if (nominatedKeys.size > 0) {
        for (const movieId of movieIds) {
          const movieGroup = movieGroups[movieId];
          const loadedIds = new Set(movieGroup.loadedCast.map(person => person.id));

          for (const person of movieGroup.allCast) {
            if (loadedIds.has(person.id)) continue;
            if (!nominatedKeys.has(roleKeyFor(person))) continue;

            const details = await this.getDetailsForCastMember(person.name);
            movieGroup.loadedCast.push({ ...person, details, needsGenderCheck: false });
            loadedIds.add(person.id);
          }
        }
      }

      return movieGroups;
    },
    async filterCastMembersByGender (castMembers) {
      // Process a specific set of cast members (same logic as filterPeopleByGender
      // but for subset). The batch's lookups run in PARALLEL (order preserved
      // by Promise.all) — awaiting one person at a time was the inner half of
      // the slow-actor-loading bug report.
      const results = await Promise.all(castMembers.map(async (person) => {
        try {
          if (!person.needsGenderCheck) return person;

          const details = await this.getDetailsForCastMember(person.name);

          // See genderEligibility.js - anything that isn't a definite
          // female/male reading counts for EVERY acting category.
          if (isEligibleForActingCategory(details?.gender, { isActress: person.isActress })) {
            return { ...person, details, needsGenderCheck: false };
          }
          return null;
        } catch (error) {
          console.error('Error filtering cast member by gender:', person.name, error);
          ErrorLogService.error('Error filtering cast member by gender:', person.name, error);
          return null;
        }
      }));

      return results.filter(Boolean);
    },
    // The number this film was ordered by, captured during the sort where
    // the library entry is already in hand. Null rather than a misleading 0
    // when the film has no score for that criterion.
    sortScoreFor (movieGroup) {
      const value = movieGroup?.sortScore;
      return Number.isFinite(value) ? value : null;
    },
    getCategorySortKey (categoryKey) {
      // Map awards categories to Cinema Roll sort keys
      const categoryMappings = {
        bestPicture: 'rating',
        bestDirector: 'direction',
        bestActor: 'performance',
        bestActress: 'performance',
        bestSupportingActor: 'performance',
        bestSupportingActress: 'performance',
        bestCasting: 'performance',
        bestScreenplay: 'story',
        bestCinematography: 'imagery',
        bestEditing: 'direction',
        bestScore: 'soundtrack',
        bestVisualEffects: 'imagery',
        bestAnimatedFeature: 'rating',
        bestDocumentaryFeature: 'rating'
      };
      return categoryMappings[categoryKey] || 'rating';
    },
    async loadMoreForMovie (movieId) {
      const movieGroup = this.eligibleOptionsByMovie.find(group => group.movieId === movieId);
      if (!movieGroup || !movieGroup.hasMore || movieGroup.isLoading) return;

      movieGroup.isLoading = true;

      try {
        // Keep loading batches until we get 3 valid people (accounting for gender filtering)
        const newlyLoadedCast = [];
        const targetCount = 3;

        while (newlyLoadedCast.length < targetCount && movieGroup.processedIndex < movieGroup.allCast.length) {
          const batchSize = 3;
          const nextBatch = movieGroup.allCast.slice(movieGroup.processedIndex, movieGroup.processedIndex + batchSize);

          if (nextBatch.length === 0) break;

          const filteredBatch = await this.filterCastMembersByGender(nextBatch);
          newlyLoadedCast.push(...filteredBatch);
          movieGroup.processedIndex += batchSize;
        }

        // Add the new cast members (up to 3) to the loaded cast, skipping anyone
        // already shown — a nominated member deep in the cast may have been
        // surfaced early, so guard against a duplicate (and duplicate :key) here.
        const alreadyLoadedIds = new Set(movieGroup.loadedCast.map(person => person.id));
        movieGroup.loadedCast.push(
          ...newlyLoadedCast.slice(0, targetCount).filter(person => !alreadyLoadedIds.has(person.id))
        );
        movieGroup.hasMore = movieGroup.processedIndex < movieGroup.allCast.length;
      } catch (error) {
        console.error('Error loading more cast for movie:', movieId, error);
        ErrorLogService.error('Error loading more cast for movie:', movieId, error);
      } finally {
        movieGroup.isLoading = false;
      }
    },
    /**
     * Everyone who worked on a film that year — the pool for a person-type
     * custom award ("I definitely need to be able to do honorary awards to
     * people", 2026-08-20).
     *
     * Cast AND crew, because an honorary award is exactly the case the fixed
     * categories don't cover: the composer, the casting director, the stunt
     * double you want to single out. Crew is already trimmed to
     * KEPT_CREW_JOBS on the way into storage, so it is a dozen or so per film;
     * cast is deliberately untrimmed (Six Degrees walks the full billing
     * list), so the whole of it is the pool and customPersonGroups decides
     * how much is on screen (ten per film, "More cast", or a name search).
     *
     * The same person on two films that year appears twice, on purpose — you
     * are honouring them for a piece of work, the way the acting categories
     * already treat a person-plus-film as the unit.
     */
    extractCustomAwardPeople (movies) {
      return customAwardPool(movies);
    },
    showMoreCustomCast (movieId) {
      const key = String(movieId);
      const depth = this.customCastDepths[key] ?? CUSTOM_AWARD_CAST_DEPTH;
      this.customCastDepths = { ...this.customCastDepths, [key]: depth + CUSTOM_AWARD_CAST_STEP };
    },
    extractPeopleFromMovies (movies, categoryKey) {
      if (isCustomAwardKey(categoryKey)) {
        return this.extractCustomAwardPeople(movies);
      }

      const people = [];

      movies.forEach(entry => {
        if (categoryKey === 'bestDirector') {
          const crew = entry.movie.crew || [];
          const directors = crew.filter(person => person.job === 'Director');

          if (directors.length > 0) {
            // Check if we already have an entry for this movie
            const existingEntry = people.find(p => p.movieId === entry.movie.id);

            if (!existingEntry) {
              // Create a single entry for the movie with all directors
              const directorNames = directors.map(d => d.name);
              people.push({
                id: `directors-${entry.movie.id}`,
                name: directorNames.join(' & '), // Combine director names
                directors, // Store all director info
                movie: entry.movie,
                movieId: entry.movie.id
              });
            }
          }
        } else if (categoryKey.includes('Actor') || categoryKey.includes('Actress')) {
          const isActress = categoryKey.includes('Actress');
          const isSupporting = categoryKey.includes('Supporting');

          const cast = entry.movie.cast || [];

          // We'll need to make API calls to get proper gender and profile_path data
          // For now, store the cast members and we'll process them with API calls later
          cast.forEach((person, index) => {
            // Basic eligibility check by position first
            let eligible = false;
            if (isSupporting) {
              eligible = index < 10; // Top 8 for supporting
            } else {
              eligible = index < 5; // Top 4 for leads
            }

            if (eligible && !people.find(p => p.name === person.name && p.movieId === entry.movie.id)) {
              people.push({
                id: person.id || person.name, // Use name as fallback for grouping
                name: person.name,
                character: person.character,
                movie: entry.movie,
                movieId: entry.movie.id,
                castPosition: index,
                isActress, // Store which category this is for
                needsGenderCheck: true // Flag that we need to check gender via API
              });
            }
          });
        }
      });

      return people;
    },
    async getDetailsForCastMember (actorName) {
      // In-memory first — a name TMDB didn't know (null) counts as answered
      // for this session, since misses aren't kept on the device.
      if (actorName in this.personDetailsCache) {
        return this.personDetailsCache[actorName];
      }

      // Concurrent callers share one request per name — the parallel grid
      // loading would otherwise fetch the same actor once per movie they
      // appear in, since the caches are only written after the response.
      if (!this.personDetailsInFlight[actorName]) {
        this.personDetailsInFlight[actorName] = this.fetchDetailsForCastMember(actorName)
          .finally(() => { delete this.personDetailsInFlight[actorName]; });
      }
      return this.personDetailsInFlight[actorName];
    },
    async fetchDetailsForCastMember (actorName) {
      // A name kept on this device by an earlier visit (or the Watchlist) is
      // still that person. This used to be a 24-hour localStorage entry per
      // name AND per awards year, so every year switch and every next-day
      // open re-asked TMDB for the whole cast at once — Sentry's N+1 on
      // PersonalAwardsScreen (2026-10-15). An entry without a kept photo
      // (written before photos were kept) is looked up once more.
      const known = rememberedPerson(actorName);
      if (known && known.profile_path !== undefined) {
        const details = { ...known, name: actorName };
        this.personDetailsCache[actorName] = details;
        return details;
      }

      const query = encodeURIComponent(actorName);
      const url = `https://api.themoviedb.org/3/search/person?api_key=${process.env.VUE_APP_TMDB_API_KEY}&query=${query}`;
      try {
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error('Failed to fetch from TMDB');
        }
        const data = await response.json();
        const personDetails = data.results && data.results.length > 0 ? data.results[0] : null;
        this.personDetailsCache[actorName] = personDetails;
        // Misses aren't kept on the device: an unknown name is retried next visit.
        rememberPerson(actorName, personDetails);
        return personDetails;
      } catch (error) {
        console.error('Error fetching TMDB person:', error);
        ErrorLogService.error('Error fetching TMDB person:', error);
        // Don't retry a failed name for the rest of this session.
        this.personDetailsCache[actorName] = null;
        return null;
      }
    },
    cleanupLocalStorageCache () {
      // The old per-year `person_<name>_<year>` entries are replaced by
      // personIdCache.js; clear any a device still carries.
      try {
        const keysToRemove = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith('person_')) keysToRemove.push(key);
        }
        keysToRemove.forEach(key => localStorage.removeItem(key));
      } catch (error) {
        console.warn('LocalStorage cleanup failed:', error);
      }
    },
    async filterPeopleByGender (people) {
      // Filter people by gender using TMDb API calls (same as FavoriteActors.vue).
      // Parallel for the same reason as filterCastMembersByGender — this list
      // can be dozens of people, and one-at-a-time awaits were a visible wait.
      const results = await Promise.all(people.map(async (person) => {
        try {
          if (!person.needsGenderCheck) return person;

          const details = await this.getDetailsForCastMember(person.name);

          // Shared with the cast-grouping path above (genderEligibility.js).
          // This branch used to exclude TMDB gender 0 ("not specified") from
          // BOTH actor and actress categories, so those people could never
          // be nominated at all - while the other path included them.
          if (isEligibleForActingCategory(details?.gender, { isActress: person.isActress })) {
            return {
              ...person,
              details, // Include the full TMDb details
              needsGenderCheck: false
            };
          }
          return null;
        } catch (error) {
          console.error('Error filtering person by gender:', person.name, error);
          ErrorLogService.error('Error filtering person by gender:', person.name, error);
          // Skip this person - don't let one API failure crash everything
          return null;
        }
      }));

      return results.filter(Boolean);
    },
    getOptionId (option) {
      try {
        if (!option) return 'unknown';

        // Best Director options are identified by movie, regardless of object
        // shape. A freshly-computed option is a movie-group ({ movieId, movie,
        // allCast }) with no top-level `id`, but a nominee restored from saved
        // (minimal) storage carries a top-level `id` ("directors-<movieId>").
        // Without normalizing here, getOptionId would classify the two shapes
        // differently (movie-X vs person-...), so a saved Best Director
        // nominee/winner would not light up in the grid when the year is
        // reopened (it shows in the top gallery, which renders nominees directly).
        if (this.selectedCategory === 'bestDirector') {
          const movieId = (option.movie && option.movie.id) || option.movieId;
          return `movie-${movieId || 'unknown'}`;
        }

        if (option.movie && !option.id) {
          // This is a movie option
          return `movie-${option.movie.id || 'unknown'}`;
        } else {
          // This is a person option. Keyed through personNomineeKey, not the
          // raw id: a saved nominee and a freshly-computed grid option for
          // the same actor routinely carry DIFFERENT ids (see
          // samePersonNominee), and an id-keyed string made them two people.
          return `person-${personNomineeKey(option)}-${option.movieId || 'unknown'}`;
        }
      } catch (error) {
        console.error('Error getting option ID:', option, error);
        ErrorLogService.error('Error getting option ID:', option, error);
        return 'error';
      }
    },
    getOptionTitle (option) {
      try {
        if (!option) return 'Unknown';

        // Special case for Best Director - extract director name from movie-grouped data structure
        if (this.selectedCategory === 'bestDirector') {
          // For Best Director, option might be a movie group with allCast containing director info
          if (option.allCast && option.allCast.length > 0) {
            return option.allCast[0].name || 'Unknown Director';
          }
          // Fallback: if it's already a director object with name
          if (option.name) {
            return option.name;
          }
          // Fallback: extract from movie crew
          if (option.movie && option.movie.crew) {
            const directors = option.movie.crew.filter(person => person.job === 'Director');
            if (directors.length > 0) {
              return directors.map(d => d.name).join(' & ');
            }
          }
          return 'Unknown Director';
        }

        if (option.movie && !option.id) {
          // This is a movie option
          return option.movie.title || 'Unknown Movie';
        } else {
          // This is a person option
          return option.name || 'Unknown Person';
        }
      } catch (error) {
        console.error('Error getting option title:', option, error);
        ErrorLogService.error('Error getting option title:', option, error);
        return 'Error';
      }
    },
    getOptionMovie (option) {
      if (option.movie && !option.id) {
        // This is a movie option, no separate movie line needed
        return null;
      } else {
        // This is a person option, show just the movie title
        return option.movie.title;
      }
    },
    getOptionRole (option) {
      if (option.movie && !option.id) {
        // This is a movie option, no role to show
        return null;
      } else {
        // This is a person option, show just the character/role. `role` is
        // the custom-award pool's field — a character for cast, a job for
        // crew, since an honorary award can go to either.
        return option.character || option.role || null;
      }
    },
    // The sibling acting category (lead vs supporting) already holding this
    // person for this movie, or null — see personalAwards.js.
    siblingConflictFor (option) {
      if (!this.isActingCategory(this.selectedCategory)) return null;
      return actingSiblingConflict(this.selectedCategory, option, this.awardsData);
    },
    siblingConflictLabel (option) {
      const sibling = this.siblingConflictFor(option);
      const name = PERSONAL_AWARD_CATEGORIES.find((category) => category.key === sibling)?.name || sibling;
      return name ? name.replace(/^Best /, '') : '';
    },
    toggleNominee (option) {
      this.awardsDataDirty = true;
      const categoryData = this.awardsData[this.selectedCategory] || { nominees: [], winner: null };

      // Adding while the sibling category holds the same person+movie is
      // blocked (the tile's badge explains why); REMOVING an existing
      // nomination is always allowed, which is also how a historical
      // double-nomination gets cleaned up.
      if (this.isActingCategory(this.selectedCategory) && !this.isNominee(option) && this.siblingConflictFor(option)) {
        return;
      }

      if (this.isActingCategory(this.selectedCategory)) {
        // For acting categories, handle multi-role nominations
        this.toggleActorNomination(option, categoryData);
      } else {
        // For non-acting categories, use simple single nomination logic
        this.toggleSingleNomination(option, categoryData);
      }

      this.awardsData[this.selectedCategory] = categoryData;
      this.scheduleSave();
    },

    toggleActorNomination (option, categoryData) {
      // Whether this person is already nominated is answered by the NOMINEE
      // LIST, never by whether we can still find them in the grid. It used
      // to be the latter: `getAllActorRolesInYear` scans the loaded grid,
      // and if it came back empty — their film is no longer among the year's
      // eligible movies, or the grid hadn't finished loading — the removal
      // branch was skipped and the add branch then pushed the empty list.
      // The × on a saved nominee's poster did nothing whatsoever, forever
      // (report -P1oV4wiVPs-5rAyJ9AN). Removal must not depend on the grid;
      // it is the one action a user can't work around.
      const hasAnyNomination = categoryData.nominees.some(nom => samePersonNominee(nom, option));

      if (hasAnyNomination) {
        // Remove all roles for this actor
        categoryData.nominees = categoryData.nominees.filter(nom => !samePersonNominee(nom, option));

        // If any of their roles was the winner, clear winner
        if (categoryData.winner && samePersonNominee(categoryData.winner, option)) {
          categoryData.winner = null;
        }
      } else {
        // Add all roles for this actor. Falling back to the tapped option
        // itself keeps a tap meaningful if the grid scan finds nothing.
        const allActorRoles = this.getAllActorRolesInYear(option);
        const rolesToAdd = allActorRoles.length > 0 ? allActorRoles : [option];
        const wasEmpty = categoryData.nominees.length === 0;

        rolesToAdd.forEach(role => {
          categoryData.nominees.push(role);
        });

        // Clear the "no nominees" flag if it was set
        if (categoryData.noNominees) {
          categoryData.noNominees = false;
        }

        // If we just added nominees, scroll to the right to show them
        if (!wasEmpty) {
          this.$nextTick(() => {
            this.scrollNomineesToRight();
          });
        }
      }
    },

    toggleSingleNomination (option, categoryData) {
      const optionId = this.getOptionId(option);
      const existingIndex = categoryData.nominees.findIndex(nom => this.getOptionId(nom) === optionId);

      if (existingIndex >= 0) {
        // Remove nominee
        categoryData.nominees.splice(existingIndex, 1);
        // If this was the winner, clear winner
        if (categoryData.winner && this.getOptionId(categoryData.winner) === optionId) {
          categoryData.winner = null;
        }
      } else {
        // Add nominee
        const wasEmpty = categoryData.nominees.length === 0;
        categoryData.nominees.push(option);
        // Clear the "no nominees" flag if it was set
        if (categoryData.noNominees) {
          categoryData.noNominees = false;
        }

        // If we just added a nominee, scroll to the right to show it
        if (!wasEmpty) {
          this.$nextTick(() => {
            this.scrollNomineesToRight();
          });
        }
      }
    },

    getAllActorRolesInYear (actor) {
      // Find all roles for this actor across all movies in the current year.
      // Takes the whole person, not an id — see samePersonNominee for why an
      // id alone doesn't identify anyone here.
      const allRoles = [];
      const seenRoles = new Set(); // Prevent duplicates

      if (this.isActingCategory(this.selectedCategory)) {
        // Search through the movie-grouped data
        this.eligibleOptionsByMovie.forEach(movieGroup => {
          const collect = (people) => {
            (people || []).forEach(person => {
              if (!samePersonNominee(person, actor)) return;
              const roleKey = `${person.movie.id}-${person.character || 'unknown'}`;
              if (seenRoles.has(roleKey)) return;
              allRoles.push(person);
              seenRoles.add(roleKey);
            });
          };
          // allCast holds cast we haven't surfaced yet; loadedCast the visible three.
          collect(movieGroup.allCast);
          collect(movieGroup.loadedCast);
        });
      }

      return allRoles;
    },
    scrollNomineesToRight () {
      // Find the nominees gallery and scroll to the right
      const gallery = document.querySelector('.current-nominees-gallery');
      if (gallery) {
        gallery.scrollTo({
          left: gallery.scrollWidth,
          behavior: 'smooth'
        });
      }
    },
    selectWinner (option) {
      this.awardsDataDirty = true;
      const categoryData = this.awardsData[this.selectedCategory] || { nominees: [], winner: null };
      categoryData.winner = option;
      this.awardsData[this.selectedCategory] = categoryData;
      this.scheduleSave();
    },
    isNominee (option) {
      const categoryData = this.awardsData[this.selectedCategory];
      if (!categoryData || !categoryData.nominees) return false;

      if (this.isActingCategory(this.selectedCategory)) {
        // For acting categories, check if any role for this actor is nominated
        return categoryData.nominees.some(nom => samePersonNominee(nom, option));
      } else {
        // For non-acting categories, check exact match
        const optionId = this.getOptionId(option);
        return categoryData.nominees.some(nom => this.getOptionId(nom) === optionId);
      }
    },
    isWinner (option) {
      const categoryData = this.awardsData[this.selectedCategory];
      if (!categoryData || !categoryData.winner) return false;

      if (this.isActingCategory(this.selectedCategory)) {
        // For acting categories, check if this actor is the winner (any role)
        return samePersonNominee(categoryData.winner, option);
      } else {
        // For non-acting categories, check exact match
        return this.getOptionId(categoryData.winner) === this.getOptionId(option);
      }
    },
    getCurrentNominees () {
      const categoryData = this.awardsData[this.selectedCategory];
      if (!categoryData || !categoryData.nominees) return [];

      if (this.isActingCategory(this.selectedCategory)) {
        // For acting categories, group by actor and show combined roles
        return this.getGroupedActorNominees(categoryData.nominees);
      } else {
        // For non-acting categories, return nominees as-is
        return categoryData.nominees;
      }
    },

    getGroupedActorNominees (nominees) {
      // Group nominees by actor ID
      const groupedByActor = {};

      nominees.forEach(nominee => {
        const actorId = personNomineeKey(nominee);

        // Try to find profile image from grid data if nominee doesn't have one
        if (!nominee.details || !nominee.details.profile_path) {
          // Look for this actor in the visible grid to get their profile image
          const gridActor = this.findActorInGrid(nominee.name);
          if (gridActor && gridActor.details && gridActor.details.profile_path) {
            nominee.details = gridActor.details;
          }
        }

        if (!groupedByActor[actorId]) {
          // Use the nominee with the best profile image as the base
          groupedByActor[actorId] = {
            ...nominee, // Base data from first role
            allRoles: [] // Array to store all roles
          };
        } else {
          // If this nominee has a better profile image, use it as the base
          if (nominee.details && nominee.details.profile_path &&
              (!groupedByActor[actorId].details || !groupedByActor[actorId].details.profile_path)) {
            groupedByActor[actorId].details = nominee.details;
          }
        }
        groupedByActor[actorId].allRoles.push(nominee);
      });

      const result = Object.values(groupedByActor);

      return result;
    },

    getGroupedRolesByMovie (roles) {
      // Group roles by movie to avoid duplicate movie titles
      const movieGroups = {};

      roles.forEach(role => {
        const movieId = role.movie.id;
        if (!movieGroups[movieId]) {
          movieGroups[movieId] = {
            movieId,
            movieTitle: role.movie.title,
            characters: []
          };
        }
        if (role.character && !movieGroups[movieId].characters.includes(role.character)) {
          movieGroups[movieId].characters.push(role.character);
        }
      });

      return Object.values(movieGroups);
    },

    findActorInGrid (actorName) {
      // Search through all visible actors in the grid to find profile image data
      for (const movieGroup of this.eligibleOptionsByMovie) {
        // Check loadedCast (visible actors)
        if (movieGroup.loadedCast) {
          const foundActor = movieGroup.loadedCast.find(actor => actor.name === actorName);
          if (foundActor && foundActor.details && foundActor.details.profile_path) {
            return foundActor;
          }
        }
        // Also check allCast in case it has better data
        if (movieGroup.allCast) {
          const foundActor = movieGroup.allCast.find(actor => actor.name === actorName);
          if (foundActor && foundActor.details && foundActor.details.profile_path) {
            return foundActor;
          }
        }
      }
      return null;
    },
    getCategoryNomineeCount (categoryKey) {
      const categoryData = this.awardsData[categoryKey];
      if (!categoryData) return 0;
      if (categoryData.noNominees) return 0; // Show 0 for "no nominees" categories
      // People, not nominations: an actor nominated in two films is one
      // nominee (bug report, 2026-08-21). The stored per-movie entries are
      // untouched - only the count reads differently.
      return distinctNomineeCount(categoryData.nominees);
    },
    getCategoryWinner (categoryKey) {
      const categoryData = this.awardsData[categoryKey];
      if (!categoryData || !categoryData.winner) return null;

      // Full title, never truncated — house rule: names and titles are not
      // clamped; there's a whole row of horizontal room here.
      return this.getOptionTitle(categoryData.winner);
    },
    // The winning movie's backdrop, laid behind the category row as a
    // banner (feedback: "the poster's always nicer... maybe the banner
    // image"). Movie winners ARE library entries (entry-level
    // customBackdropPath wins, same as Home's banner); person winners carry
    // their movie under .movie.
    categoryBannerStyle (categoryKey) {
      const winner = this.awardsData[categoryKey]?.winner;
      const backdrop = winner?.customBackdropPath || winner?.movie?.backdrop_path;
      if (!backdrop) return null;
      const url = `https://image.tmdb.org/t/p/w500${backdrop}`;
      // Left-heavy scrim keeps the text legible; the image reveals toward
      // the chevron end.
      return {
        backgroundImage: `linear-gradient(90deg, rgba(13, 13, 13, 0.94) 0%, rgba(13, 13, 13, 0.82) 45%, rgba(13, 13, 13, 0.35) 100%), url(${url})`,
        backgroundPosition: 'center',
        backgroundSize: 'cover'
      };
    },
    isCategoryMarkedAsNoNominees (categoryKey) {
      const categoryData = this.awardsData[categoryKey];
      return categoryData && categoryData.noNominees === true;
    },
    getNewMoviesForYear (year, existingAwards) {
      // Get the list of movies that weren't available when awards were last completed
      if (!existingAwards.availableMovieIds) {
        return []; // No stored movie list, can't determine what's new
      }

      return this.allEntriesWithFlatKeywordsAdded.filter(entry => {
        const entryYear = new Date(entry.movie.release_date).getFullYear();
        const notShort = !entry.movie.runtime || entry.movie.runtime > 40;
        const isNewMovie = !existingAwards.availableMovieIds.includes(entry.movie.id);
        return entryYear === year && notShort && isNewMovie;
      });
    },
    sortOptionsByRelevantRating (options, categoryKey) {
      // Map awards categories to Cinema Roll sort keys (same as dropdown)
      const categoryMappings = {
        bestPicture: 'rating', // Overall calculated total
        bestDirector: 'direction',
        bestActor: 'performance',
        bestActress: 'performance',
        bestSupportingActor: 'performance',
        bestSupportingActress: 'performance',
        bestCasting: 'performance',
        bestScreenplay: 'story',
        bestCinematography: 'imagery',
        bestEditing: 'direction', // Close to direction
        bestScore: 'soundtrack',
        bestVisualEffects: 'imagery',
        bestAnimatedFeature: 'rating',
        bestDocumentaryFeature: 'rating'
      };

      const sortCriteria = categoryMappings[categoryKey] || 'rating';

      // Convert person options to their corresponding movie entries for sorting
      const optionsWithMovieData = options.map(option => {
        if (option.movie && !option.movieId) {
          // This is already a movie entry
          return option;
        } else {
          // This is a person option - find the movie entry
          const movieEntry = this.allEntriesWithFlatKeywordsAdded.find(entry => entry.movie.id === option.movieId);
          // Return the movie entry but keep the original option data
          return { ...movieEntry, originalOption: option };
        }
      }).filter(entry => entry); // Remove any null entries

      // Sort using the exact same logic as the main app
      const sortedMovieData = optionsWithMovieData.sort((a, b) => {
        return this.sortResultsLikeMainApp(a, b, sortCriteria);
      });

      // Convert back to original options (person or movie)
      return sortedMovieData.map(entry => entry.originalOption || entry);
    },
    sortResultsLikeMainApp (a, b, sortKey) {
      // Exact copy of Home.vue's sortResults method
      const sortValueA = this.getSortValue(a, sortKey);
      const sortValueB = this.getSortValue(b, sortKey);

      if (sortValueA === sortValueB) {
        const secondarySortValueA = this.mostRecentRating(a).calculatedTotal;
        const secondarySortValueB = this.mostRecentRating(b).calculatedTotal;

        if (secondarySortValueA < secondarySortValueB) {
          return 1; // Always sort best on top for awards
        }
        if (secondarySortValueA > secondarySortValueB) {
          return -1; // Always sort best on top for awards
        }
        return 0;
      }

      if (sortValueA < sortValueB) {
        return 1; // Always sort best on top for awards
      }
      if (sortValueA > sortValueB) {
        return -1; // Always sort best on top for awards
      }

      return 0;
    },
    getSortValue (item, key) {
      // Exact copy of Home.vue's getSortValue method
      if (key === "rating") {
        return this.mostRecentRating(item).calculatedTotal;
      } else if (key === "release") {
        return new Date(item.movie.release_date);
      } else if (key === "title") {
        return item.movie.title;
      } else if (key === "watched") {
        const date = this.mostRecentRating(item).date || "3/22/1982";
        return new Date(date);
      } else if (key === "views") {
        return item.ratings.length;
      } else {
        const keyScore = parseInt(this.mostRecentRating(item)[key]);
        const keysToCompare = ["direction", "imagery", "impression", "love", "performance", "soundtrack", "stickiness", "story"];
        const isKeyScoreHighestScore = keysToCompare.some((keyToCompare) => {
          const keyToCompareScore = parseInt(this.mostRecentRating(item)[keyToCompare]);
          return keyToCompareScore >= keyScore;
        });
        return isKeyScoreHighestScore ? keyScore : 0;
      }
    },
    mostRecentRating (media) {
      try {
        // Use the same mostRecentRating logic as the main app
        return getRating(media) || { calculatedTotal: 0 };
      } catch (error) {
        console.error('Error getting most recent rating:', media, error);
        ErrorLogService.error('Error getting most recent rating:', media, error);
        return { calculatedTotal: 0 };
      }
    },
    convertNomineeToMinimal (nominee) {
      // Convert nominees to minimal storage format while preserving role data
      if (!nominee) return null;

      // Handle director movie-group structure: { allCast: [{name, directors, movieId}], movie: {...} }
      if (nominee.allCast && nominee.allCast.length > 0 && nominee.movie) {
        const director = nominee.allCast[0];
        return {
          type: 'person',
          id: director.id,
          name: director.name,
          movieId: nominee.movie.id,
          directors: director.directors
        };
      }

      // Check if this is a person nominee (has name and movieId)
      if (nominee.name && nominee.movieId) {
        // This is a person (actor/actress/director)
        const minimal = {
          type: 'person',
          id: nominee.id,
          name: nominee.name,
          movieId: nominee.movieId
        };

        // Preserve role-specific data
        if (nominee.character) {
          minimal.character = nominee.character; // For actors/actresses
        }
        if (nominee.directors) {
          minimal.directors = nominee.directors; // For directors
        }
        if (nominee.details && nominee.details.profile_path) {
          minimal.profilePath = nominee.details.profile_path; // For display
        }

        return minimal;
      } else if (nominee.movie) {
        // Check if this is a movie nominee (has movie property)
        // This is a movie entry
        return {
          type: 'movie',
          movieId: nominee.movie.id
          // No additional role data needed for movies
        };
      }

      // Fallback - unknown structure
      console.warn('🤔 Unknown nominee structure:', nominee);
      return nominee;
    },
    expandNomineeFromMinimal (minimalNominee) {
      return expandNomineeFromMinimalShared(minimalNominee, this.allEntriesWithFlatKeywordsAdded);
    },
    isActingCategory (categoryKey) {
      // An invented award is never an acting category, whatever it is called.
      // Slugs are lowercase so `includes('Actor')` cannot match one today —
      // but "Best Actor Impression" relying on letter case for correctness is
      // luck, not design. Gender gating and the lead/supporting sibling
      // conflict both hang off this.
      if (isCustomAwardKey(categoryKey)) return false;
      return categoryKey && (categoryKey.includes('Actor') || categoryKey.includes('Actress'));
    },
    shouldShowTextOverlay (categoryKey) {
      // Show text overlay for Best Director, the acting categories, and any
      // person-type custom award — a tile showing a film's poster has to say
      // WHICH person it stands for. Hidden for movie categories, where the
      // poster is the answer.
      if (this.isCustomPersonCategory(categoryKey)) return true;
      return categoryKey === 'bestDirector' || this.isActingCategory(categoryKey);
    },
    isCustomPersonCategory (categoryKey) {
      if (!isCustomAwardKey(categoryKey)) return false;
      return this.categories.find((category) => category.key === categoryKey)?.type === 'person';
    },
  }
};
</script>

<style lang="scss">
@import '@/assets/scss/prompt-card';

.personal-awards {
  .awards-notice {
    text-align: center;

    .alert-link {
      cursor: pointer;
    }
  }

  .cinemaroll-modal-body {
    padding-top: 0 !important;
  }

  .awards-header {
    padding: 1rem 0;

    /* On the Awards tab the header is only the new-movies card, when there
       is one; the strips above it carry the spacing. */
    &.awards-header-page {
      padding: 0;

      .new-movies-card {
        margin: 0 0 0.75rem;
      }
    }

    h2 {
      font-size: 1.5rem;
      font-weight: 700;
    }

    .new-movies-card {
      background: #161616;
      border: 1px solid #2e2e2e;
      border-radius: 10px;
      margin-top: 0.75rem;
      padding: 0.75rem 1rem 0.25rem;
    }

    .new-movies-title {
      color: #eee;
      font-size: 0.95rem;
      margin-bottom: 0.75rem;
    }

    .new-movies-row {
      /* House poster-row shape: fixed image heights, tops and bottoms
         aligned, captions flow freely below, horizontal scroll as needed. */
      align-items: flex-start;
      display: flex;
      gap: 0.75rem;
      overflow-x: auto;
      padding-bottom: 0.25rem;
    }

    .new-movie-card {
      flex: 0 0 92px;
      width: 92px;
    }

    .new-movie-poster {
      border: 1px solid #2e2e2e;
      border-radius: 6px;
      display: block;
      height: 138px;
      object-fit: cover;
      width: 92px;
    }

    .new-movie-poster-blank {
      align-items: center;
      background: #222;
      color: #ccc;
      display: flex;
      font-size: 0.7rem;
      justify-content: center;
      padding: 0.25rem;
      text-align: center;
    }

  }

  .awards-form {
    min-height: 500px;

    .category-grid {
      .category-buttons {
        display: grid;
        gap: 8px;
        /* One full-width row per category — the list pane of the drill. */
        grid-template-columns: 1fr;
        padding: 0 4px;


        .category-btn {
          align-items: center;
          background: #161616;
          border: 1px solid #2e2e2e;
          border-radius: 10px;
          color: #eee;
          display: flex;
          gap: 0.75rem;
          justify-content: space-between;
          min-height: 60px;
          padding: 0.7rem 0.9rem;
          text-align: left;
          transition: transform 0.1s, background-color 0.1s;

          &:active {
            background: #1f1f1f;
            transform: scale(0.985);
          }

          &.has-banner {
            border-color: #3a3a3a;
            min-height: 72px;

            .category-name,
            .category-winner {
              text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
            }

            .category-chevron {
              color: rgba(255, 255, 255, 0.75);
            }

            &:active {
              /* background-image rows can't darken via background-color;
                 press feedback stays on the scale. */
              transform: scale(0.985);
            }
          }

          &.disabled {
            cursor: not-allowed;
            opacity: 0.4;
          }

          .category-row-main {
            display: flex;
            flex-direction: column;
            min-width: 0;
            row-gap: 2px;
          }

          .category-name {
            font-size: 0.9rem;
            font-weight: 600;
            line-height: 1.2;
          }

          .category-meta {
            color: #999;
            font-size: 0.75rem;
          }

          .category-winner {
            color: #ffd700;
            font-size: 0.75rem;
            line-height: 1.2;
          }

          .category-no-nominees {
            color: #999;
            font-size: 0.75rem;
            font-style: italic;
          }

          .category-row-side {
            align-items: center;
            column-gap: 0.5rem;
            display: flex;
            flex: 0 0 auto;
          }

          /* The slide-over affordance: every enabled row points right. */
          .category-chevron {
            color: #777;
            font-size: 0.9rem;
          }

          .green-checkmark {
            align-items: center;
            background-color: #28a745;
            border-radius: 50%;
            color: white;
            display: flex;
            font-size: 0.75rem;
            height: 16px;
            justify-content: center;
            width: 16px;
          }
        }
      }
    }

    .category-detail {
      display: flex;
      flex-direction: column;

      .section-title {
        font-size: 0.85em;
        font-weight: 600;
        letter-spacing: 0.5px;
        margin-bottom: 8px;
        text-transform: uppercase;

        .instruction-text {
          font-size: 0.75em;
          font-style: italic;
          font-weight: 400;
          letter-spacing: normal;
          opacity: 0.8;
          text-transform: none;
        }
      }

      .nominees-grid {
        display: grid;
        gap: 6px;
        grid-template-columns: repeat(3, 1fr);
        margin-bottom: 16px;

        @media (min-width: 576px) {
          gap: 8px;
        }

        /* A tile blocked by its lead/supporting sibling reads as inert. */
        .nominee-tile.sibling-conflict:not(.winner) {
          cursor: default;
          filter: grayscale(0.6);
          opacity: 0.55;
        }

        .nominee-tile {
          aspect-ratio: 2/3;
          border-radius: 6px;
          cursor: pointer;
          overflow: hidden;
          position: relative;
          transition: border-color 0.1s, box-shadow 0.1s;
          will-change: border-color, box-shadow;

          &.text-bg-dark {
            border: 2px solid #6c757d;

            &.winner {
              border-color: #28a745;
              box-shadow: 0 0 0 2px rgba(40,167,69,0.4);
            }
          }

          .nominee-image {
            height: 100%;
            left: 0;
            position: absolute;
            top: 0;
            width: 100%;

            img {
              height: 100%;
              object-fit: cover;
              width: 100%;
            }
          }

          .nominee-status-overlay {
            position: absolute;
            right: 4px;
            top: 4px;
            z-index: 2;

            .status-icon {
              background: rgba(0,0,0,0.7);
              border-radius: 4px;
              color: white;
              font-size: 0.9em;
              padding: 2px 4px;

              &.winner {
                background: rgba(0, 0, 0, 0.75);
                color: #ffd700;
              }

              &.nominee {
                background: #28a745; // Green circle background
                color: white; // White checkmark
                border-radius: 50%; // Make it circular
                width: 20px; // Fixed width for circle
                height: 20px; // Fixed height for circle
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 0.8em; // Smaller checkmark to fit in circle
                font-weight: bold;
              }
            }
          }

          .nominee-info-overlay {
            background: linear-gradient(transparent, rgba(0,0,0,0.8));
            bottom: 0;
            color: white;
            left: 0;
            padding: 8px 6px 6px;
            position: absolute;
            right: 0;

            .nominee-title {
              font-size: 0.75em;
              font-weight: 600;
              line-height: 1.2;
              margin-bottom: 1px;
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;

              &.allow-wrap {
                white-space: normal;
                text-overflow: unset;
                overflow: visible;
              }
            }

            .nominee-subtitle {
              font-size: 0.65em;
              opacity: 0.9;
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;
            }

            .nominee-movie {
              font-size: 0.65em;
              opacity: 0.9;
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;
              margin-bottom: 1px;
            }

            .nominee-conflict {
              color: #ffd54f;
              font-size: 0.6em;
              font-weight: 600;
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;
            }

            .nominee-role {
              font-size: 0.6em;
              opacity: 0.8;
              overflow: hidden;
              text-overflow: ellipsis;
              white-space: nowrap;
              font-style: italic;
            }
          }
        }
      }

      .sticky-top-section {
        background: #000000;
        border-bottom: 1px solid #333;
        /* Full-bleed within the drill pane (its 1rem inset is cancelled
           here and restored as inner padding), sticky against the page
           scroll so the nominees stay in view while browsing the grids. */
        margin: 0 -1rem;
        padding: 12px 1rem 8px;
        position: sticky;
        top: 0;
        z-index: 10;

        /* Was `.category-header h5`, styling a wrapper that no longer exists
           — a dead rule, which is how the category name came to be missing
           from this pane entirely. The h5 carries the class itself now. */
        .category-header-row {
          /* Link pinned to the left edge, titles block to the right edge -
             "put that on the right edge and keep the categories link on the
             left edge" (2026-08-21). Centered vertically rather than
             baseline-aligned: the right side is two stacked lines, and the
             link should sit level with the block, not with the first line's
             baseline. */
          align-items: center;
          display: flex;
          gap: 0.75rem;
          justify-content: space-between;
        }

        .category-header-titles {
          text-align: right;
        }

        /* Inside the header row the heading is one of two stacked lines on
           the right, not a section break - kill the section-title's own
           spacing so the pair reads as a unit. */
        .category-header-titles .section-title {
          margin: 0;
        }

        .nominees-instruction-row {
          align-items: center;
          display: flex;
          gap: 0.5rem;
          justify-content: flex-end;
        }

        /* Compact inside the pinned bar: the 40px panel-bar sizing would
           thicken the whole strip. The tap target stays honest - the icon
           only ever appears next to the text that was just tapped. */
        .sticky-trash {
          min-height: 0;
          min-width: 0;
          padding: 0 0.15rem;
        }

        /* Tighter than the panel-bar copy: it shares a row with the category
           name inside the pinned bar, where 40px of button height would
           thicken the whole strip. Still comfortably tappable via padding. */
        .sticky-back {
          flex: none;
          font-size: 0.8rem;
          min-height: 0;
          padding: 0.15rem 0.4rem 0.15rem 0;
        }

        .category-header {
          color: #fff;
          font-size: 1rem;
          font-weight: 600;
          margin: 0 0 0.1rem;
        }

        .category-title-clickable {
          cursor: pointer;
          transition: color 0.2s;

          &:hover {
            color: #ccc;
          }

          &.clicked {
            color: #ffc107;
          }
        }

        .trash-icon {
          position: absolute;
          top: 0;
          right: 0;
          font-size: 0.8rem;
          padding: 2px 6px;
          transition: all 0.2s;
          animation: fadeInScale 0.2s ease-out;
          color: white;

          &:hover {
            transform: scale(1.1);
            color: #ff6b6b;
          }
        }

        @keyframes fadeInScale {
          from {
            opacity: 0;
            transform: scale(0.8);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }

        .section-title {
          color: white;
        }
      }

      .current-nominees-section {
        margin-bottom: 8px;

        .current-nominees-gallery {
          align-content: flex-start;
          align-items: flex-start;
          display: flex;
          flex-wrap: nowrap; // No wrapping for horizontal scroll
          gap: 4px;
          justify-content: flex-start;
          overflow-x: auto;
          overflow-y: visible;
          padding: 8px 4px;
          position: relative;

          .no-nominees-placeholder {
            align-items: center;
            color: #999;
            display: flex;
            flex-direction: column; // Stack vertically
            font-size: 0.8em;
            font-style: italic;
            gap: 8px; // Space between button and text
            height: 142px; // Match poster height (138 + borders) to prevent jumping
            justify-content: center;
            width: 100%;

            .no-nominees-btn {
              border-radius: 6px;
              font-size: 0.8em;
              padding: 6px 12px;
              transition: background-color 0.1s;

              i {
                margin-right: 6px;
              }
            }
          }

          .current-nominee-poster {
            cursor: pointer;
            flex-grow: 0;
            flex-shrink: 0;
            transition: opacity 0.1s;
            // House poster size (92x138), same as the Trophy Case shelves.
            width: 92px;

            &.winner {
              .nominee-poster-image {
                border: 2px solid #ffd700;
                box-shadow: 0 0 8px rgba(255, 215, 0, 0.5);
              }
            }

            .nominee-poster-image {
              aspect-ratio: 2/3; // True poster ratio, matching everywhere else
              border-radius: 4px;
              border: 2px solid #333;
              min-width: 40px;
              overflow: hidden;
              position: relative;
              width: 100%;

              img {
                height: 100%;
                object-fit: cover;
                width: 100%;
              }

              .winner-overlay {
                align-items: center;
                background: rgba(0,0,0,0.8);
                border-radius: 50%;
                display: flex;
                height: 18px;
                justify-content: center;
                position: absolute;
                right: 2px;
                top: 2px;
                width: 18px;

                .winner-crown {
                  color: #ffd700;
                  font-size: 0.7em;
                }
              }

              .remove-nominee-btn {
                align-items: center;
                background: rgba(0,0,0,0.8);
                border-radius: 50%;
                border: none;
                color: white;
                cursor: pointer;
                display: flex;
                font-size: 0.7em; // Slightly smaller for better fit
                height: 18px;
                justify-content: center;
                left: 2px;
                line-height: 1;
                opacity: 0.8;
                position: absolute;
                top: 2px;
                width: 18px;

                i {
                  display: flex;
                  align-items: center;
                  justify-content: center;
                }
              }
            }

            .nominee-poster-name {
              color: white;
              font-size: 0.6em;
              font-weight: 500;
              line-height: 1.2;
              margin-top: 4px;
              text-align: center;

              .actor-name {
                font-weight: 600;
                margin-bottom: 2px;
              }

              .all-roles {
                font-size: 0.9em;
                opacity: 0.8;
                margin-top: 2px;

                .role-entry {
                  margin-bottom: 1px;

                  .role-movie {
                    font-size: 0.85em;
                    font-weight: 500;
                  }

                  .role-character {
                    font-size: 0.8em;
                    font-style: italic;
                    opacity: 0.9;
                  }
                }
              }
            }
          }
        }
      }

      .available-options-section {
        display: flex;
        flex-direction: column;
        flex: 1;
        padding-top: 24px;

        .nominees-grid {
          flex: 1;
          overflow-y: auto;

          .loading-container {
            align-items: center;
            display: flex;
            flex-direction: column;
            grid-column: 1 / -1; // Span all grid columns
            height: 200px;
            justify-content: center;
            text-align: center;

            .spinner-border {
              margin: 0 auto;
            }

            p {
              color: #6c757d;
              font-size: 0.9em;
              margin-top: 8px;
            }
          }
        }

        .movie-groups {
          display: flex;
          flex-direction: column;
          gap: 24px;

          .movie-group {
            /* Says out loud what the ordering is. #ccc, not Bootstrap's .text-muted,
   which fails contrast on these dark panels (see .claude/rules/vue-ui.md). */
.options-sort-note {
  color: #ccc;
  font-size: 0.78rem;
  margin: 0 0 0.6rem;
}

.movie-sort-score {
  color: #ccc;
  font-size: 0.72rem;
  margin-left: auto;
  white-space: nowrap;
}

.movie-group-header {
              align-items: baseline;
              display: flex;
              gap: 8px;
              margin-bottom: 12px;

              .movie-title {
                color: #f8f9fa;
                font-size: 0.9em;
                font-weight: 600;
                margin: 0;
              }

              .movie-year {
                color: #adb5bd;
                font-size: 0.8em;
                font-weight: 400;
              }
            }

            .nominees-grid {
              display: grid;
              gap: 6px;
              grid-template-columns: repeat(3, 1fr);
              margin-bottom: 12px;

              @media (min-width: 576px) {
                gap: 8px;
              }
            }

            .load-more-section {
              text-align: center;

              .load-more-btn {
                border-color: #6c757d;
                color: #f8f9fa;
                font-size: 0.8em;
                padding: 4px 12px;
                transition: background-color 0.1s, transform 0.1s;

                &:hover {
                  background-color: rgba(255, 255, 255, 0.1);
                  border-color: #adb5bd;
                }

                &:active {
                  background-color: rgba(255, 255, 255, 0.2);
                  transform: scale(0.98);
                }

                &:disabled {
                  opacity: 0.6;
                  cursor: not-allowed;
                }

                i {
                  font-size: 0.9em;
                }
              }
            }
          }
        }

        .loading-container {
          align-items: center;
          display: flex;
          flex-direction: column;
          height: 200px;
          justify-content: center;
          text-align: center;

          .spinner-border {
            margin: 0 auto;
          }

          p {
            color: #6c757d;
            font-size: 0.9em;
            margin-top: 8px;
          }
        }
      }
    }
  }
}

// Make modal wider on larger screens
@media (min-width: 768px) {
  :deep(.cinemaroll-modal-content) {
    max-height: 85vh !important;
    max-width: 650px !important;
  }

  /* The pop-up's fixed box only: on the Awards page this cut the list of
     films to a sliver on any screen 768 wide or more (the open Duo, an iPad). */
  .awards-form:not(.awards-form-page) {
    .category-grid,
    .category-detail {
      height: calc(85vh - 200px);
      max-height: 600px;
    }
  }
}

@media (min-width: 992px) {
  :deep(.cinemaroll-modal-content) {
    max-width: 750px !important;
  }
}

.awards-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  padding: 3rem 1rem;
  color: #ccc;
  text-align: center;

  .awards-loading-text {
    margin: 0;
    color: #ccc;
  }

  .awards-loading-retry {
    min-height: 44px;
  }
}

.awards-modal-footer {
  .saved-message {
    font-size: 0.9em;
    font-weight: 600;
  }

  .auto-save-note {
    font-size: 0.8em;
  }

  .completion-section {
    .btn {
      font-weight: 600;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
      transition: transform 0.1s, box-shadow 0.1s;

      // Mobile touch feedback
      -webkit-tap-highlight-color: rgba(40, 167, 69, 0.3);
      touch-action: manipulation;

      &:active {
        transform: scale(0.98);
        box-shadow: 0 1px 2px rgba(0,0,0,0.2);
      }

      // Enhanced mobile touch states
      @media (hover: none) and (pointer: coarse) {
        &:active {
          transform: scale(0.95);
          box-shadow: 0 1px 2px rgba(0,0,0,0.3);
        }
      }

      i {
        color: #ffd700;
      }
    }
  }

  .progress-section {
    font-size: 0.8em;
    text-align: right;
    color: #f8f9fa; // Ensure text is visible on dark backgrounds
  }
}

// Black background for all themes on sticky section
.sticky-top-section {
  .btn-outline-secondary {
    border-color: #6c757d;
    color: #f8f9fa;
    transition: background-color 0.1s, transform 0.1s;

    // Mobile touch feedback
    -webkit-tap-highlight-color: rgba(255, 255, 255, 0.3);
    touch-action: manipulation;

    &:hover {
      background-color: rgba(255, 255, 255, 0.1);
      border-color: #adb5bd;
    }

    &:active {
      background-color: rgba(255, 255, 255, 0.2);
      transform: scale(0.98);
    }

    // Enhanced mobile touch states
    @media (hover: none) and (pointer: coarse) {
      &:active {
        background-color: rgba(255, 255, 255, 0.3);
        transform: scale(0.95);
      }
    }
  }
}
/* The drill slider: both panes live side by side on a double-wide track;
   selection slides the track one screen left. A single composited
   transform is the entire animation — nothing resizes, nothing reflows. */
.awards-slider {
  display: flex;
  /* clip, not hidden: an overflow-hidden ancestor becomes the sticky
     containing block and silently kills the nominees bar's position:
     sticky. clip paints identically but leaves stickiness against the
     page scroll intact. (hidden first as a fallback for old engines.) */
  overflow: hidden;
  overflow: clip;
  /* Bleed through the page's side padding so full-width children (the
     sticky nominees bar) can genuinely reach the screen edges… */
  margin: 0 -1rem;
}

.awards-pane {
  flex: 0 0 100%;
  min-width: 0;
  /* …while normal pane content keeps its 1rem inset. */
  padding: 0 1rem;
}

/* The slide is margin-left on the LIST pane, deliberately not transform:
   a transformed ancestor disables position:sticky in WebKit/Blink, which
   silently killed the pinned nominees bar. Margin animation relayouts two
   fixed-width panes per frame — cheap — and leaves the detail pane
   transform-free so its sticky bar actually sticks. */
.list-pane {
  transition: margin-left 0.35s cubic-bezier(0.25, 0.8, 0.35, 1);
}

.awards-slider.showing-detail .list-pane {
  margin-left: -100%;
  /* The hidden list can be taller than the detail — don't let it stretch
     the page while offscreen. */
  max-height: 70vh;
  overflow: hidden;
}

.panel-bar {
  align-items: center;
  display: flex;
  gap: 0.5rem;
  /* flex-end, not space-between: the back link that used to anchor the left
     side moved into the sticky bar (2026-08-21), and Remove award / the
     trash were always right-edge controls. space-between with one child
     would silently drag them to the left edge. */
  justify-content: flex-end;
  margin-bottom: 0.5rem;
}

/* Understated: removing an award you invented is a real action but not one
   the pane should push you toward. #b9b9b9 on the dark pane is ~8:1, and the
   40px height is the house minimum tap target. */
.panel-remove,
.panel-edit {
  background: none;
  border: none;
  color: #b9b9b9;
  font-size: 0.75rem;
  min-height: 40px;
  padding: 0 0.25rem;
}

/* Mobile-first: press feedback only, never a hover state that sticks. */
.panel-remove:active,
.panel-edit:active {
  color: #fff;
}

.custom-award-add {
  margin-top: 0.6rem;
}

/* Dashed, and quieter than a category row — an invitation, not a fourteenth
   category. */
.custom-award-open {
  background: none;
  border: 1px dashed #3a3a3a;
  border-radius: 8px;
  color: #b9b9b9;
  font-size: 0.85rem;
  min-height: 44px;
  width: 100%;
}

.custom-award-open:active {
  background: #1f1f1f;
  color: #fff;
}

.custom-award-form {
  background: #161616;
  border: 1px solid #2e2e2e;
  border-radius: 8px;
  padding: 0.7rem;
}

.custom-award-input {
  background: #1f1f1f;
  border: 1px solid #3a3a3a;
  color: #fff;
  /* A UA-imposed minimum width beats width: 100% in a narrow column — see
     .claude/rules/vue-ui.md. */
  min-width: 0;
}

.custom-people-search {
  margin-bottom: 0.8rem;
}

.custom-people-empty {
  color: #ccc;
  font-size: 0.85rem;
}

.custom-award-input::placeholder {
  color: #8a8a8a;
}

/* One connected two-segment control, the same shape Six Degrees' hint row
   uses. Selection is shown by the light fill, not a coloured outline. */
.custom-award-types {
  display: flex;
  margin-top: 0.6rem;
}

.custom-award-type {
  background: #1f1f1f;
  border: 1px solid #3a3a3a;
  color: #b9b9b9;
  flex: 1;
  font-size: 0.78rem;
  /* House minimum tap target. */
  min-height: 40px;
  padding: 0 0.5rem;
}

.custom-award-type:first-child {
  border-radius: 6px 0 0 6px;
}

.custom-award-type:last-child {
  border-left: none;
  border-radius: 0 6px 6px 0;
}

.custom-award-type.active {
  background: #e8e8e8;
  border-color: #e8e8e8;
  color: #111;
}

/* Mobile-first: press feedback only, never a hover state that sticks. */
.custom-award-type:active:not(.active) {
  background: #2b2b2b;
  color: #fff;
}

/* The "Every year" switch: a checkbox-style row. #e8e8e8 / #b9b9b9 on the
   dark form are both well above 7:1; the tick is the app's amber. */
.custom-award-every-year {
  align-items: center;
  background: none;
  border: none;
  color: #e8e8e8;
  display: flex;
  flex-wrap: wrap;
  font-size: 0.85rem;
  gap: 0.25rem 0.5rem;
  margin-top: 0.6rem;
  min-height: 40px;
  padding: 0;
  text-align: left;
  width: 100%;
}

.custom-award-every-year .bi {
  color: #b9b9b9;
  font-size: 1rem;
}

.custom-award-every-year.active .bi {
  color: #ffc107;
}

.custom-award-every-year-note {
  color: #b9b9b9;
  flex-basis: 100%;
  font-size: 0.75rem;
  padding-left: 1.5rem;
}

.custom-award-every-year:active {
  color: #fff;
}

.custom-award-actions {
  display: flex;
  gap: 0.5rem;
  justify-content: flex-end;
  margin-top: 0.6rem;
}

.custom-award-edit {
  margin-bottom: 0.8rem;
}

/* Amber on the form's #161616 is ~10:1. */
.custom-award-warning {
  color: #ffc107;
  font-size: 0.75rem;
  margin: 0.5rem 0 0;
}

.custom-award-error {
  color: #ff8a80;
  font-size: 0.75rem;
  margin: 0.5rem 0 0;
}

.sticky-sentinel {
  height: 1px;
  margin-top: -1px;
  visibility: hidden;
}

/* Teleported to <body>; covers the transparent iOS status-bar strip
   (Dynamic Island area) only while the nominees bar is pinned. Height is
   0 on non-notched devices, so it's a no-op everywhere else. */
.awards-safe-area-shade {
  background: #000000;
  height: env(safe-area-inset-top, 0px);
  left: 0;
  position: fixed;
  right: 0;
  top: 0;
  z-index: 1100;
}

.panel-back {
  align-items: center;
  background: none;
  border: none;
  color: #adb5bd;
  display: flex;
  font-size: 0.9rem;
  gap: 0.25rem;
  min-height: 40px;
  padding: 0.25rem 0.5rem 0.25rem 0;
}

.panel-back:active {
  opacity: 0.6;
}

.panel-trash {
  background: none;
  border: none;
  color: #ff6a6a;
  font-size: 1rem;
  min-height: 40px;
  min-width: 40px;
}

.panel-trash:active {
  opacity: 0.6;
}

/* ---- The 2026-12-10 makeover (Matt: "The awards screen needs love … a full
   makeover to make it read better"). Same parts, same taps; what changed is
   the order the eye meets them in:
     - one line says where you are: the Categories link, then the category's
       name, large, beside it (the name used to be small on the far right);
     - a quiet label for each of the two jobs, "Nominees" and "Add nominees",
       each with one plain sentence about what a tap does;
     - on the Awards page the films to choose from are a grid that fills the
       width (it was three huge tiles across on a wide screen, cut off);
     - the category list goes two across when there is room.
   Later in the file so it wins over the rules above. ---- */
.personal-awards .awards-form .category-detail {
  .section-title {
    align-items: baseline;
    color: #c4c4c4;
    display: flex;
    flex-wrap: wrap;
    font-size: 0.72rem;
    font-weight: 700;
    gap: 0.1rem 0.5rem;
    letter-spacing: 0.1em;
    margin-bottom: 6px;

    .nominee-count {
      color: #fff;
      letter-spacing: 0;
    }

    .instruction-text {
      color: #d6d6d6;
      font-size: 0.86rem;
      font-style: normal;
      font-weight: 400;
      letter-spacing: 0;
      opacity: 1;
      text-transform: none;
    }
  }

  .sticky-top-section {
    background: #0c0d0f;
    padding: 10px 1rem 4px;

    /* Link, then name, on one line; the nominees label under both. */
    .category-header-row {
      align-items: center;
      column-gap: 0.6rem;
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      row-gap: 6px;
    }

    .category-header-titles {
      display: contents;
    }

    .sticky-back {
      align-items: center;
      color: #c4c4c4;
      display: inline-flex;
      font-size: 0.85rem;
      gap: 0.15rem;
      min-height: 40px;
      padding: 0 0.5rem 0 0;
    }

    .category-header {
      font-size: 1.3rem;
      font-weight: 700;
      line-height: 1.15;
      margin: 0;
      min-width: 0;
      text-align: left;
    }

    .nominees-instruction-row {
      grid-column: 1 / -1;
      justify-content: flex-start;
    }

    .section-title {
      color: #c4c4c4;
      margin: 0;
    }
  }

  .current-nominees-section {
    margin-bottom: 0;

    .current-nominees-gallery {
      gap: 6px;
      padding: 6px 0 8px;

      .no-nominees-placeholder {
        color: #c4c4c4;
        font-style: normal;
      }

      .current-nominee-poster .nominee-poster-image {
        border-color: #3a3a3a;

        /* The X is drawn small but takes a 40-point tap. */
        .remove-nominee-btn {
          height: 22px;
          left: 3px;
          opacity: 1;
          top: 3px;
          width: 22px;

          &::before {
            content: '';
            inset: -9px;
            position: absolute;
          }
        }

        .winner-overlay {
          height: 22px;
          right: 3px;
          top: 3px;
          width: 22px;
        }
      }

      .current-nominee-poster.winner .nominee-poster-image {
        border-color: #ffd700;
        box-shadow: 0 0 0 1px #ffd700;
      }
    }
  }

  .available-options-section {
    padding-top: 16px;
  }

  .options-sort-note {
    color: #d6d6d6;
    font-size: 0.86rem;
    margin: 0 0 0.75rem;
  }

  .nominees-grid .nominee-tile.text-bg-dark {
    border: 1px solid #3a3a3a;
    border-radius: 4px;

    &.winner {
      border-color: #ffd700;
      box-shadow: 0 0 0 1px #ffd700;
    }
  }

  .movie-groups .movie-group .movie-group-header .movie-title {
    font-size: 1rem;
  }
}

/* On the Awards page: as many posters across as fit, about a hundred points
   each (three on a phone, six or seven on the open Duo or an iPad). The
   pop-up keeps its three. */
.personal-awards .awards-form.awards-form-page {
  .category-detail .nominees-grid,
  .category-detail .available-options-section .movie-groups .movie-group .nominees-grid {
    grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
    overflow: visible;
  }

  /* The category list: two across when a row has room to stay readable. */
  @media (min-width: 700px) {
    .category-grid .category-buttons {
      grid-template-columns: 1fr 1fr;
    }
  }
}

/* The Awards page uses the width it has: the films grid and the two-across
   list want more than the 640-point reading column other pages keep. */
@media screen and (min-width: 832px) {
  .personal-awards .cinemaroll-modal.page-mode .cinemaroll-modal-content {
    max-width: 980px;
  }
}

/* "Movies you've watched since you last nominated": a label, then each film
   as a banner with its title set on it. One film fills the row; several sit
   side by side and scroll. */
.personal-awards .awards-header.awards-header-page .new-movies-card {
  background: none;
  border: 0;
  border-bottom: 1px solid #2e2e2e;
  border-radius: 0;
  padding: 0 4px 0.75rem;

  .new-movies-title {
    color: #c4c4c4;
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    margin-bottom: 0.5rem;
    text-transform: uppercase;
  }

  .new-movies-row {
    gap: 0.5rem;
    padding-bottom: 0;
  }
}

.personal-awards .new-movie-banner {
  aspect-ratio: 16 / 7;
  background: #17181b;
  border-radius: 6px;
  flex: 1 0 min(100%, 280px);
  max-width: 400px;
  min-width: 0;
  overflow: hidden;
  position: relative;

  .new-movie-banner-image {
    display: block;
    height: 100%;
    object-fit: cover;
    object-position: center 25%;
    width: 100%;
  }

  /* White on the picture, over a shade that darkens toward the title's corner. */
  &::after {
    background: linear-gradient(to top, rgba(0, 0, 0, 0.82) 0%, rgba(0, 0, 0, 0.35) 45%, rgba(0, 0, 0, 0) 75%);
    content: '';
    inset: 0;
    position: absolute;
  }

  &.is-plain::after {
    display: none;
  }

  .new-movie-banner-title {
    bottom: 0.5rem;
    color: #fff;
    font-family: "Lobster", cursive;
    font-size: 1.45rem;
    left: 0.75rem;
    line-height: 1.1;
    position: absolute;
    right: 0.75rem;
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.9);
    z-index: 1;
  }
}

/* Several at once: each about two thirds of a phone's width, so the next peeks in. */
.personal-awards .new-movies-row:has(.new-movie-banner + .new-movie-banner) .new-movie-banner {
  flex: 0 0 min(72%, 300px);
}
</style>