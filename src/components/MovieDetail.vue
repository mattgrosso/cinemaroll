<template>
  <div class="movie-detail-page">
    <!-- Header with backdrop and title -->
    <!-- The touch handlers do nothing unless an open iPhone Duo is showing
         the poster here: then a finger on the poster scrolls the details
         beside it (duoPosterScroll.js). -->
    <div class="movie-header" @touchstart="onPosterTouch('start', $event)" @touchmove="onPosterTouch('move', $event)" @touchend="onPosterTouch('end', $event)" @touchcancel="onPosterTouch('end', $event)">
      <div class="home-link" :class="{'loading': isLoading}" @click="goBack" role="button" :aria-label="`Back to ${backLabel}`">
        <div v-if="isLoading" class="spinner-border spinner-border-sm text-light" role="status">
          <span class="visually-hidden">Loading...</span>
        </div>
        <template v-else>
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-caret-left-fill" viewBox="0 0 16 16">
            <path d="m3.86 8.753 5.482 4.796c.646.566 1.658.106 1.658-.753V3.204a1 1 0 0 0-1.659-.753l-5.48 4.796a1 1 0 0 0 0 1.506z"/>
          </svg>
          <span>{{ backLabel }}</span>
        </template>
      </div>
      <!-- On an OPEN iPhone Duo the poster stands in for the wide backdrop,
           as the left page of a two-page spread (duo.scss). -->
      <img v-if="movie && duoPosterPath"
           :src="`https://image.tmdb.org/t/p/w780${duoPosterPath}`"
           :alt="`${movie.title} poster`"
           class="backdrop-image duo-poster">
      <img v-else-if="movie && getBackdropPath()"
           :src="`https://image.tmdb.org/t/p/w1280${getBackdropPath()}`"
           :alt="`${movie.title} backdrop`"
           class="backdrop-image">
      <div class="header-overlay">
        <h1 v-if="movie">{{ movie.title }}</h1>
      </div>
    </div>

    <!-- Movie details content -->
    <div class="movie-content" v-if="movie">
      <div class="container">
        <div v-if="movie.isPendingReconciliation" class="pending-reconciliation-notice">
          Rated offline - not yet matched to a real movie.
          <router-link :to="`/reconcile/${result.dbKey}`">Find the match</router-link>
        </div>
        <!-- The facts strip (2026-09-30 redesign): the four numbers a film
             page is opened for, on one row — your score with its rank (the
             same three-way toggle as before, stacked: the rank or
             "normalized rating" sits under the number, no "your score"), the Letterboxd crowd's rating,
             the year, the runtime. Everything below folds. -->
        <div class="fact-strip rating-runtime-and-date">
          <a class="fact fact-year link" @click.stop="searchFor(`${getYear(result)}`)">
            <span class="fact-value">{{getYear(result)}}</span>
            <span class="fact-label">released</span>
          </a>
          <div class="fact fact-runtime">
            <span class="fact-value">{{prettifyRuntime(result)}}</span>
            <span class="fact-label">runtime</span>
          </div>
          <!-- The WHOLE tile cycles the score, not only the number (report,
               2026-11-29: "tapping the glyph doesn't bring me back to my
               rating"). On the glyph step the control is an empty line a
               few pixels wide, so a tap on the tile missed it. -->
          <div class="fact fact-score" :class="{ 'fact-score--glyph': scoreView === 'glyph' }" @click="cycleScoreView">
            <!-- The fingerprint is this tile's background, a glyph with no
                 words (Matt, 2026-11-29). The two rows of three tiles stay
                 exactly as they were: a row of its own under the strip was
                 tried the same evening and he hated it. -->
            <ScoreFingerprint :entry="previousEntry" />
            <span class="rating-with-rank">
              <ToggleableRating
                ref="scoreToggle"
                :rating="ratingForMedia(result)"
                :normalizedRating="normalizedRatingForMedia(result)"
                :rankLabel="ordinalRank || ''"
                :glyphStep="!!fingerprintSummary"
                stacked
                @typeChanged="scoreView = $event"
              />
            </span>
          </div>
        </div>

        <!-- Letterboxd | Wikipedia | Add rating (Matt, 2026-09-30). Two-up
             when there is no Letterboxd account to show. The old
             .letterboxd-status-button class is NOT used here: the grid
             result's copy of that rule is unscoped and sized it to 32px. -->
        <div class="details-actions" :class="{ 'two-up': !$store.state.settings.letterboxdConnected }">
          <button
            v-if="$store.state.settings.letterboxdConnected"
            type="button"
            class="action-tile action-letterboxd"
            :class="letterboxdTile"
            :title="letterboxdTileLabel"
            :aria-label="letterboxdTileLabel"
            @click="logOnLetterboxd">
            <img :src="letterboxdTile === 'log' ? 'https://a.ltrbxd.com/logos/letterboxd-decal-dots-pos-mono-500px.png' : 'https://a.ltrbxd.com/logos/letterboxd-decal-dots-pos-rgb-500px.png'" alt="" class="action-letterboxd-icon">
            <span>{{ { log: 'Log it', 'log-again': 'Log again', logged: 'On Letterboxd' }[letterboxdTile] }}</span>
          </button>
          <button type="button" class="action-tile" @click="goToWikipedia()">
            <i class="bi bi-wikipedia"></i><span>Wikipedia</span>
          </button>
          <!-- Opens a conversation with Claude about this film (claudeChat.js). -->
          <button type="button" class="action-tile action-talk" title="Talk this film over with Claude" @click="talkItOver">
            <i class="bi bi-chat-dots"></i><span>Talk it over</span>
          </button>
          <button type="button" class="action-tile action-primary" @click="rateMedia(topStructure(result))">
            <i class="bi bi-plus-circle"></i><span>Add rating</span>
          </button>
        </div>
        <!-- Report 2026-10-11: the log link carries the new stars, but
             Letterboxd's log screen keeps the stars a film already has. -->
        <div v-if="relogStars && relogStars.from !== 'section'" class="letterboxd-stars-card" role="status">
          <p>
            New rating: <strong>{{ starsFor(relogStars.newStars) }}</strong>.
            Letterboxd keeps your old {{ starsFor(relogStars.oldStars) }}, so change the stars there.
          </p>
          <div class="letterboxd-stars-actions">
            <button type="button" class="letterboxd-stars-open" @click="openLetterboxdLog">Open Letterboxd</button>
            <button type="button" class="letterboxd-stars-cancel" @click="relogStars = null">Cancel</button>
          </div>
        </div>

        <!-- Credits (Matt, 2026-10-06: "what I'm looking for is director,
             I'm looking for cast members, and I have to scroll pretty far
             down to find them"). Who made it, in white and big enough to
             read at a glance, right under the actions (his second pass the
             same night: "below the Letterboxd, Wikipedia, Add rating"). The cast line
             shows as many whole names as fit — never part of a name — and
             "+N more" opens the rest in place; every name is a link with its
             count without opening anything. The film's web gets a labelled
             button of its own, nowhere near a chevron. -->
        <div v-if="directorNames.length || castPeople.length" class="credits-band">
          <p v-if="directorNames.length" id="directors" class="credit-line credit-directors">
            <span class="credit-label">Directed by</span>
            <a v-for="name in directorNames" :key="name" class="credit-name" @click.stop="searchFor(name, 'director')">{{ name }}<CountMark :count="countDirector(name)" /></a>
          </p>
          <div v-if="castPeople.length" id="cast" class="credit-line credit-cast">
            <div class="credit-cast-head">
              <span class="credit-label">Cast</span>
              <span class="credit-cast-actions">
                <!-- Follow someone from this film for new-film pushes (2026-12-17). -->
                <button v-if="followCandidates.length" type="button" class="follow-button" aria-label="Follow someone from this film" @click.stop="followSheetOpen = true"><i class="bi bi-bell"></i><span>Follow</span></button>
                <button type="button" class="web-button" aria-label="See this film's web" @click.stop="openWeb"><i class="bi bi-diagram-3"></i><span>Web</span></button>
              </span>
            </div>
            <NameRow :people="castPeople" :expanded="castExpanded" :lines="2" @pick="searchFor($event, 'cast')" @more="castExpanded = true" />
            <button v-if="castExpanded" type="button" class="credit-fewer" @click="castExpanded = false">Fewer</button>
          </div>
        </div>
        <FollowPeopleSheet v-if="followSheetOpen" :people="followCandidates" @close="followSheetOpen = false" />

        <div class="detail-band detail-band--you">
        <!-- One panel, one list: a thin line per viewing — how and when, then
             the score; tap for the criteria and Edit/Delete — then the club,
             a line per friend with their stars where your score sits (report,
             2026-10-04, second pass: no "You" heading, and the club out of
             its pills). Best since moved down to a tile of its own. -->
        <!-- Your viewings and the club are separate concepts (Matt, 2026-10-06:
             "too closely coupled"), so they are separate panels. -->
        <div v-if="getAllRatings(previousEntry)" class="you-panel">
          <!-- A viewing brought in from Letterboxd scores the stars doubled
               (2026-11-14): say so, and offer the real rating form. Rating
               it by hand drops the mark (RateMovie), which ends this. -->
          <div v-if="importedViewing" class="imported-note" role="note">
            <p>
              <span v-if="importedViewing.rating.letterboxdUnrated">Brought in from Letterboxd with no stars, so it sits in the middle for now.</span>
              <span v-else>Brought in from Letterboxd at {{ starsFor(importedViewing.rating.letterboxdStars) }}, so every part of the score is the same.</span>
            </p>
            <button type="button" class="imported-rate" @click="editRating(importedViewing.index)">Rate it properly</button>
          </div>
          <div class="ratings-and-comparison-wrapper">
          <div class="ratings-section">
            <div class="accordion">
              <div class="accordion-item" v-for="(rating, index) in getAllRatings(previousEntry)" :key="index">
                <h2 class="accordion-header" :id="`heading-${index}`">
                  <button class="accordion-button collapsed" type="button" data-bs-toggle="collapse" :data-bs-target="`#collapse-${index}`" aria-expanded="false" :aria-controls="`collapse-${index}`">
                    <!-- Date first, in white — a diary line — and the medium
                         as a quiet chip (Matt, 2026-10-06: the line "doesn't
                         look that great"). -->
                    <span class="medium-and-date">
                      <span class="viewing-date">{{ viewingDateLabel(rating.date) }}</span>
                      <!-- Tap the medium for every film watched that way
                           (report, 2026-10-17). It sits inside the collapse
                           button, whose Bootstrap handler runs in the capture
                           phase and still toggles — harmless, the page is
                           leaving for Home. -->
                      <span v-if="rating.medium" class="viewing-medium" role="link" :aria-label="`Every film watched: ${rating.medium}`" @click.stop="searchForMedium(rating.medium)">{{ rating.medium }}</span>
                      <span v-if="watchNumberLabel(index)" class="viewing-watch-number">{{ watchNumberLabel(index) }}</span>
                    </span>
                    <span class="viewing-score">{{formatScore(rating.calculatedTotal)}}</span>
                    <i class="bi bi-chevron-down viewing-chevron"></i>
                  </button>
                </h2>
                <div :id="`collapse-${index}`" class="accordion-collapse collapse" :aria-labelledby="`heading-${index}`">
                  <div class="accordion-body">
                    <!-- The eight criteria as small tiles, four across, each
                         with its whole name (2026-10-06: the table with
                         rotated "stry"/"sndtk" headers "looks sort of bad"). -->
                    <div class="criteria-grid">
                      <div v-for="criterion in viewingCriteria(rating)" :key="criterion.key" class="criterion">
                        <span class="criterion-value">{{ criterion.value }}</span>
                        <span class="criterion-label">{{ criterion.label }}</span>
                      </div>
                    </div>
                    <div class="d-flex justify-content-end mt-2">
                      <!-- Edit sits BEFORE delete, and is the safer of the two
                           on purpose. Bug report 2026-08-25 (Natalie): "I rate
                           a movie and then I don't feel like it's right so I
                           go to rewrite it, so I delete the rating, but then I
                           forget to." Delete-and-retype was the only way to
                           change a rating; the gap between the two steps is
                           where the rating went missing. -->
                      <div class="btn btn-sm btn-secondary me-1" @click="editRating(index)">Edit Rating</div>
                      <div :id="`delete-button-${result.dbKey}-${index}`" class="delete-button btn btn-sm btn-warning" @click="showConfimDeleteButton(result.dbKey, index)">Delete Rating</div>
                      <div :id="`confirm-delete-button-${result.dbKey}-${index}`" class="confirm-delete-button d-none col-12 d-flex justify-content-between align-items-center">
                        <p class="m-0">Are you sure?</p>
                        <div>
                          <div class="btn btn-sm btn-info me-1" @click="showDeleteButton(result.dbKey, index)">Nevermind</div>
                          <div class="btn btn-sm btn-danger" @click="deleteRating(previousEntry, index)">Yes, Delete</div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          </div>
        </div>
        <div v-if="clubFriends.length" class="club-panel">
          <FriendsWhoSaw :tmdbId="movie && movie.id" label="Club" compact />
        </div>

        <!-- Letterboxd and Critics are tiles, two across, like the film band:
             the outside voices, under your own lines and the club's. -->
        <div class="detail-tiles">
        <DetailSection v-if="letterboxdWrittenReviews.length || letterboxdFilmLine || canRelog" id="letterboxd" tile label="Letterboxd" tone="you" :summary="letterboxdSummary" class="letterboxd-section">
          <p v-if="letterboxdFilmLine" class="letterboxd-film mb-1">
            <a :href="letterboxdFilmUrl" target="_blank" rel="noopener" @click="trackLetterboxdOpen">{{ letterboxdFilmLine }}</a>
          </p>
          <div class="letterboxd-reviews">
            <div v-for="review in letterboxdWrittenReviews" :key="review.id" class="letterboxd-review">
              <a v-if="review.url" :href="review.url" target="_blank" rel="noopener" class="letterboxd-review-date">{{ watchedDateLabel(review.watchedDate) }}</a>
              <span v-else class="letterboxd-review-date">{{ watchedDateLabel(review.watchedDate) }}</span>
              <p class="letterboxd-review-text mb-0">{{ review.review }}</p>
            </div>
          </div>
          <!-- Report 2026-10-10: a rewatch the diary can't tell apart (a manual
               override, a second viewing the same day) still needs a way in.
               It lived as a small "Log again" link under the action tiles
               until 2026-11-15 ("I don't know what it's for and it looks
               bad"); here it can say what it does. -->
          <button v-if="canRelog" type="button" class="letterboxd-relog" @click="relogOnLetterboxd('section')">
            Log another viewing on Letterboxd
          </button>
          <div v-if="relogStars && relogStars.from === 'section'" class="letterboxd-stars-card in-section" role="status">
            <p>
              New rating: <strong>{{ starsFor(relogStars.newStars) }}</strong>.
              Letterboxd keeps your old {{ starsFor(relogStars.oldStars) }}, so change the stars there.
            </p>
            <div class="letterboxd-stars-actions">
              <button type="button" class="letterboxd-stars-open" @click="openLetterboxdLog">Open Letterboxd</button>
              <button type="button" class="letterboxd-stars-cancel" @click="relogStars = null">Cancel</button>
            </div>
          </div>
        </DetailSection>
        <!-- Critics' reviews (report, 2026-10-06: "contemporary reviews ...
             Ebert or Pauline Kael ... a brief summary and then a link to the
             full article"). A tile beside Letterboxd since 2026-10-06 (Matt: "group
             all of the critiques of the movie in one place"), so your
             viewings, the club, Letterboxd and the critics read as one
             conversation. Looked up only when opened, because the first look
             at a film is a web search; aws-lambda/criticReviews.js decides
             which reviews are worth showing. -->
        <DetailSection id="critics" tile label="Critics" tone="film" :summary="criticsRowSummary" @toggle="onCriticsToggle">
          <div class="critics">
            <!-- CinemaScore (Matt, 2026-10-06): the opening-night exit poll,
                 shown as one more review — a grade, who gave it, what it
                 means — not as a guide. Looked up with the critics; it has
                 its own cache and its own silence when there is no grade. -->
            <div v-if="cinemaScore.score" class="critic-review cinemascore">
              <p class="critic-role">Opening night<span class="critic-verdict">CinemaScore {{ cinemaScore.score.grade }}</span></p>
              <p class="critic-byline">Audience exit poll, {{ cinemaScore.score.year }}</p>
              <p class="critic-summary">{{ cinemaScoreReading(cinemaScore.score.grade) }}</p>
              <a :href="cinemaScoreSite" target="_blank" rel="noopener" class="critic-link">About CinemaScore <i class="bi bi-box-arrow-up-right"></i></a>
            </div>
            <p v-if="critics.state === 'loading'" class="critics-note">Searching for reviews. The first look at a film takes about half a minute.</p>
            <div v-for="review in critics.reviews" :key="review.url" class="critic-review">
              <p class="critic-role">{{ criticRoleLabel(review.role) }}<span v-if="review.verdict" class="critic-verdict">{{ review.verdict }}</span></p>
              <p class="critic-byline">{{ criticByline(review) }}</p>
              <p class="critic-summary">{{ review.summary }}</p>
              <a :href="review.url" target="_blank" rel="noopener" class="critic-link">Read the review<span v-if="review.paywalled"> (may be paywalled)</span> <i class="bi bi-box-arrow-up-right"></i></a>
            </div>
            <p v-if="critics.state === 'ready' && !critics.reviews.length" class="critics-note">No reviews from the critics we trust turned up for this one.</p>
            <p v-if="critics.state === 'failed'" class="critics-note">The search didn't come back. Try again later.</p>
            <p v-if="critics.state === 'error'" class="critics-note">
              {{ critics.message }}
              <button type="button" class="critics-retry" @click="loadCritics">Try again</button>
            </p>
            <p v-if="critics.state === 'ready' && critics.reviews.length" class="critics-credit">Found by web search and summarised by AI. Tap through for the critic's own words.</p>
          </div>
        </DetailSection>
        </div>

        </div>

        <div class="detail-band">
          <p class="band-title">The film</p>
          <!-- Tiles, two across, so the people band sits half as far down
               (report, 2026-10-04). An open tile takes the full width. -->
          <div class="detail-tiles">
        <DetailSection id="genres" tile label="Genres" tone="film" :summary="listSummary(turnArrayIntoList(topStructure(result).genres, 'name'), 4)">
        <div class="genres mb-3">
          <h4>Genre<span v-if="multipleEntries(turnArrayIntoList(topStructure(result).genres, 'name'))">s</span></h4>
          <p class="long-list">
            <a
              v-for="(genre, index) in topStructure(result).genres"
              :key="index"
              class="link me-2"
              @click.stop="searchFor(genre.name, 'genre')"
            >
              {{genre.name}}<CountMark :count="countGenre(genre.name)" />
            </a>
          </p>
        </div>
        </DetailSection>
        <DetailSection v-if="academyAwardWins.length || academyAwardNominations.length || personalAwardWins.length || personalAwardNominations.length || friendAwards.length || otherAwardWins.length || otherAwardNominations.length" id="awards" tile label="Awards" tone="awards" :summary="awardsSummary">
        <!-- Awards -->
        <div v-if="academyAwardWins.length || academyAwardNominations.length || personalAwardWins.length || personalAwardNominations.length || friendAwards.length || otherAwardWins.length || otherAwardNominations.length" class="awards mb-3">
          <h4>Awards</h4>
          <div class="awards-body">
            <div v-if="personalAwardWins.length || personalAwardNominations.length" class="award-group personal-awards">
              <h5>{{ personalAwardSectionTitle }}</h5>
              <h6 v-if="personalAwardWins.length">Won</h6>
              <div v-if="personalAwardWins.length" class="winners">
                <a v-for="award in personalAwardWins" :key="award.id" class="link col-12" @click="openPersonalAwardsYear(award.year)">
                  {{award.category}}
                  <span v-if="award.names">({{parseNamesToList(award.names)}})</span>
                </a>
              </div>
              <h6 v-if="personalAwardNominations.length">Nominated</h6>
              <div v-if="personalAwardNominations.length" class="nominees">
                <a v-for="award in personalAwardNominations" :key="award.id" class="link col-12" @click="openPersonalAwardsYear(award.year)">
                  {{award.category}}
                  <span v-if="award.names">({{parseNamesToList(award.names)}})</span>
                </a>
              </div>
            </div>

            <!-- The club's awards (Matt, 2026-10-06): anyone's ceremony, from
                 Movie Log or Cinema Roll, published beside their ratings. -->
            <div v-for="group in friendAwards" :key="`${group.friend}|${group.ceremony}`" class="award-group friend-awards">
              <h5>{{ group.ceremony }} <span class="friend-awards-who">{{ group.friend }}</span></h5>
              <h6 v-if="group.won.length">Won</h6>
              <div v-if="group.won.length" class="winners">
                <a v-for="award in group.won" :key="`${award.year}-${award.category}-${award.name || ''}`" class="link col-12 friend-award" @click="openFriendAwardsYear(group, award.year)">
                  {{ award.label }} <span class="friend-award-year">{{ award.year }}</span>
                  <span v-if="award.name" class="friend-award-name">({{ award.name }})</span>
                </a>
              </div>
              <h6 v-if="group.nominated.length">Nominated</h6>
              <div v-if="group.nominated.length" class="nominees">
                <a v-for="award in group.nominated" :key="`${award.year}-${award.category}-${award.name || ''}`" class="link col-12 friend-award" @click="openFriendAwardsYear(group, award.year)">
                  {{ award.label }} <span class="friend-award-year">{{ award.year }}</span>
                  <span v-if="award.name" class="friend-award-name">({{ award.name }})</span>
                </a>
              </div>
            </div>

            <div v-if="academyAwardWins.length || academyAwardNominations.length" class="award-group academy-awards">
              <h5>Academy Awards</h5>
              <h6 v-if="academyAwardWins.length">Won</h6>
              <div v-if="academyAwardWins.length" class="winners">
                <a v-for="award in academyAwardWins" :key="award.id" class="link col-12" @click="goToWikipedia(award.ceremony)">
                  {{award.category}}
                  <span v-if="award.isActing" >({{parseNamesToList(award.names)}})</span>
                </a>
              </div>
              <h6 v-if="academyAwardNominations.length">Nominated</h6>
              <div v-if="academyAwardNominations.length" class="nominees">
                <a v-for="award in academyAwardNominations" :key="award.id" class="link col-12" @click="goToWikipedia(award.ceremony)">
                  {{award.category}}
                  <span v-if="award.isActing" >({{parseNamesToList(award.names)}})</span>
                </a>
              </div>
            </div>

            <div v-if="otherAwardWins.length || otherAwardNominations.length" class="award-group other-awards">
              <h5>Other Ceremonies</h5>
              <h6 v-if="otherAwardWins.length">Won</h6>
              <div v-if="otherAwardWins.length" class="winners">
                <a v-for="award in otherAwardWins" :key="award.id" class="link col-12" @click="goToWikipedia(award.wikipediaQuery)">
                  {{award.ceremony}} &middot; {{award.category}}
                  <span v-if="award.names">({{parseNamesToList(award.names)}})</span>
                </a>
              </div>
              <h6 v-if="otherAwardNominations.length">Nominated</h6>
              <div v-if="otherAwardNominations.length" class="nominees">
                <a v-for="award in otherAwardNominations" :key="award.id" class="link col-12" @click="goToWikipedia(award.wikipediaQuery)">
                  {{award.ceremony}} &middot; {{award.category}}
                  <span v-if="award.names">({{parseNamesToList(award.names)}})</span>
                </a>
              </div>
            </div>
          </div>
        </div>
        </DetailSection>
        <DetailSection v-if="(topStructure(result).flatKeywords && topStructure(result).flatKeywords.length) || isEditingKeywords" id="keywords" tile label="Keywords" tone="film" :summary="listSummary(sortedFlatKeywords, 4)">
        <!-- Keywords -->
        <div v-if="(topStructure(result).flatKeywords && topStructure(result).flatKeywords.length) || isEditingKeywords" class="keywords mb-3">
          <div class="keywords-header d-flex align-items-center">
            <h4 class="mb-0 me-2">Keyword<span v-if="multipleEntries(topStructure(result).flatKeywords)">s</span></h4>
            <button
              type="button"
              class="keyword-edit-toggle btn btn-sm btn-link p-0"
              :aria-label="isEditingKeywords ? 'Close keyword editor' : 'Edit keywords'"
              @click.stop="toggleKeywordEditor">
              <i :class="isEditingKeywords ? 'bi bi-check-lg' : 'bi bi-pencil'"></i>
            </button>
          </div>

          <p v-if="!isEditingKeywords" class="long-list">
            <a v-for="(keyword, index) in sortedFlatKeywords" :key="index" class="link" @click.stop="searchFor(keyword, 'keyword')">
              {{keyword}}<CountMark :count="keywordCounts[keyword]" /><span v-if="index !== topStructure(result).flatKeywords.length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>

          <div v-else class="keyword-editor">
            <div class="keyword-chip-list">
              <span v-for="(keyword, index) in sortedFlatKeywords" :key="`chip-${index}`" class="keyword-chip">
                <span class="keyword-chip-label">{{ keyword }}</span>
                <button
                  type="button"
                  class="keyword-chip-remove"
                  :aria-label="`Remove ${keyword}`"
                  @click.stop="removeKeyword(keyword)">
                  <i class="bi bi-x"></i>
                </button>
              </span>
              <span v-if="!sortedFlatKeywords.length" class="text-muted small">No keywords yet — add one below.</span>
            </div>

            <div class="keyword-add-row">
              <input
                v-model="keywordInput"
                type="text"
                class="form-control form-control-sm keyword-add-input"
                placeholder="Add keyword…"
                autocomplete="off"
                @keydown.enter.prevent="addTypedKeyword"
                @keydown.esc.prevent="closeKeywordEditor"/>
            </div>

            <ul v-if="keywordSuggestions.length" class="keyword-suggestion-list">
              <li
                v-for="suggestion in keywordSuggestions"
                :key="`sug-${suggestion.name}`"
                class="keyword-suggestion-item"
                @click.stop="addKeyword(suggestion.name)">
                <span class="keyword-suggestion-name">{{ suggestion.name }}</span>
                <CountMark :count="suggestion.count" />
              </li>
            </ul>

            <button
              v-if="canCreateTypedKeyword"
              type="button"
              class="btn btn-sm btn-outline-light keyword-create-new"
              @click.stop="addTypedKeyword">
              Add new keyword "{{ trimmedKeywordInput }}"
            </button>
          </div>
        </div>
        </DetailSection>
        <DetailSection v-if="(viewingTags && viewingTags.length) || isEditingTags" id="tags" tile label="Tags" tone="film" :summary="tagsSummary">
        <!-- Tags -->
        <div v-if="(viewingTags && viewingTags.length) || isEditingTags" class="tags mb-3">
          <div class="tags-header d-flex align-items-center">
            <h4 class="mb-0 me-2">Tag<span v-if="multipleEntries(viewingTags)">s</span></h4>
            <button
              v-if="result && result.ratings && result.ratings.length"
              type="button"
              class="tag-edit-toggle btn btn-sm btn-link p-0"
              :aria-label="isEditingTags ? 'Close tag editor' : 'Edit tags'"
              @click.stop="toggleTagEditor">
              <i :class="isEditingTags ? 'bi bi-check-lg' : 'bi bi-pencil'"></i>
            </button>
          </div>

          <p v-if="!isEditingTags && viewingTags.length" class="long-list">
            <a v-for="(tag, index) in sortedTags" :key="index" class="link" @click.stop="searchForTag(tag)">
              {{tag}}<CountMark :count="tagCounts[tag]" /><span v-if="index !== viewingTags.length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>

          <div v-else-if="isEditingTags" class="tag-editor">
            <div v-for="(rating, ratingIndex) in orderedRatingsForEditor" :key="rating._editorKey" class="viewing-block">
              <button
                type="button"
                class="viewing-header"
                :aria-expanded="expandedViewingKeys[rating._editorKey] ? 'true' : 'false'"
                @click.stop="toggleViewingExpansion(rating._editorKey)">
                <span class="viewing-header-label">
                  <i :class="expandedViewingKeys[rating._editorKey] ? 'bi bi-chevron-down' : 'bi bi-chevron-right'"></i>
                  <span v-if="rating.medium" class="viewing-medium">{{ rating.medium }}</span>
                  <span v-if="rating.medium && rating.date">&nbsp;on&nbsp;</span>
                  <span v-if="rating.date">{{ formattedDate(rating.date) }}</span>
                  <span v-if="!rating.medium && !rating.date">Viewing {{ ratingIndex + 1 }}</span>
                </span>
                <span v-if="!expandedViewingKeys[rating._editorKey] && tagsForRating(rating).length" class="viewing-tag-preview">
                  {{ tagsForRating(rating).join(', ') }}
                </span>
              </button>

              <div v-if="expandedViewingKeys[rating._editorKey]" class="viewing-body">
                <div class="tag-chip-list">
                  <span v-for="tagTitle in tagsForRating(rating)" :key="`chip-${rating._editorKey}-${tagTitle}`" class="tag-chip">
                    <span class="tag-chip-label">{{ tagTitle }}</span>
                    <button
                      type="button"
                      class="tag-chip-remove"
                      :aria-label="`Remove ${tagTitle}`"
                      @click.stop="removeTagFromViewing(rating._editorKey, tagTitle)">
                      <i class="bi bi-x"></i>
                    </button>
                  </span>
                  <span v-if="!tagsForRating(rating).length" class="text-muted small">No tags on this viewing yet.</span>
                </div>

                <div class="tag-add-row">
                  <input
                    v-model="tagInputs[rating._editorKey]"
                    type="text"
                    class="form-control form-control-sm tag-add-input"
                    placeholder="Add tag…"
                    autocomplete="off"
                    @keydown.enter.prevent="addTypedTag(rating._editorKey)"
                    @keydown.esc.prevent="closeTagEditor"/>
                </div>

                <ul v-if="tagSuggestionsFor(rating._editorKey).length" class="tag-suggestion-list">
                  <li
                    v-for="suggestion in tagSuggestionsFor(rating._editorKey)"
                    :key="`sug-${rating._editorKey}-${suggestion.name}`"
                    class="tag-suggestion-item"
                    @click.stop="addTagToViewing(rating._editorKey, suggestion.name)">
                    <span class="tag-suggestion-name">{{ suggestion.name }}</span>
                    <CountMark :count="suggestion.count" />
                  </li>
                </ul>

                <button
                  v-if="canCreateTypedTagFor(rating._editorKey)"
                  type="button"
                  class="btn btn-sm btn-outline-light tag-create-new"
                  @click.stop="addTypedTag(rating._editorKey)">
                  Add new tag "{{ trimmedTagInputFor(rating._editorKey) }}"
                </button>
              </div>
            </div>
          </div>
        </div>
        </DetailSection>
        <DetailSection v-if="hasBoxOfficeInfo" id="boxoffice" tile label="Box office" tone="plain" :summary="boxOfficeSummary">
        <!-- Box Office -->
        <div v-if="hasBoxOfficeInfo" class="box-office mb-3">
          <h4>Box Office</h4>
          <!-- The domestic run as it was reported at the time, from Box
               Office Archive (Matt's rescue of the old Box Office Mojo,
               2026-10-14), ahead of TMDB's one worldwide number. -->
          <dl v-if="archiveBoxOffice" class="box-office-history">
            <div><dt>Domestic</dt><dd>{{ formatCurrency(archiveBoxOffice.domestic) }}<span v-if="archiveBoxOffice.domesticToday" class="box-office-note" :title="archiveBoxOffice.domesticTodayByRuns ? dollarsExplanation.runs : dollarsExplanation.gross">{{ formatMoneyShort(archiveBoxOffice.domesticToday) }} {{ archiveTodaysDollars }}</span></dd></div>
            <div v-if="archiveBoxOffice.opening"><dt>Opening weekend</dt><dd>{{ formatCurrency(archiveBoxOffice.opening.gross) }}<span class="box-office-note"><template v-if="archiveBoxOffice.opening.rank">#{{ archiveBoxOffice.opening.rank }}</template><template v-if="archiveBoxOffice.opening.theaters"> · {{ archiveBoxOffice.opening.theaters.toLocaleString() }} theaters</template><template v-if="archiveBoxOffice.opening.average"> · {{ formatMoneyShort(archiveBoxOffice.opening.average) }} each</template></span></dd></div>
            <div v-if="archiveBoxOffice.weekends"><dt>Weekends</dt><dd>{{ archiveBoxOffice.atOne }} at #1<span class="box-office-note">{{ archiveBoxOffice.inTopTen }} in the top ten · {{ archiveBoxOffice.weekends }} charted</span></dd></div>
            <div v-if="archiveBoxOffice.biggest"><dt>Biggest weekend</dt><dd>{{ formatCurrency(archiveBoxOffice.biggest.gross) }}<span v-if="archiveBoxOffice.biggest.week" class="box-office-note">week {{ archiveBoxOffice.biggest.week }}</span></dd></div>
            <div v-if="archiveBoxOffice.widest"><dt>Widest release</dt><dd>{{ archiveBoxOffice.widest.toLocaleString() }} theaters<span v-if="archiveBoxOffice.days" class="box-office-note">{{ archiveBoxOffice.days }} days in release</span></dd></div>
            <div v-if="archiveBoxOffice.worldwide || movieRevenue"><dt>Worldwide</dt><dd>{{ formatCurrency(archiveBoxOffice.worldwide || movieRevenue) }}<span v-if="!archiveBoxOffice.worldwide" class="box-office-note">TMDB</span></dd></div>
            <div v-if="movieBudget"><dt>Budget</dt><dd>{{ formatCurrency(movieBudget) }}<span v-if="archiveBudgetToday" class="box-office-note" :title="dollarsExplanation.budget">{{ formatMoneyShort(archiveBudgetToday) }} {{ archiveBudgetLabel }}</span></dd></div>
          </dl>
          <p v-else class="long-list mb-0">
            <span v-if="movieBudget">Budget: {{ formatCurrency(movieBudget) }}</span>
            <br v-if="movieBudget && movieRevenue">
            <!-- A film Box Office History doesn't know: TMDB's one worldwide
                 number, said to be TMDB's (2026-11-09). -->
            <span v-if="movieRevenue">Box Office: {{ formatCurrency(movieRevenue) }}<span class="box-office-note">TMDB, worldwide</span></span>
          </p>
          <p v-if="archiveBoxOffice?.tickets" class="box-office-footnote">Restated from the old site's estimate of {{ archiveBoxOffice.tickets.toLocaleString() }} tickets sold<template v-if="archiveBoxOffice.runs">, across {{ archiveBoxOffice.runs.length }} releases ({{ archiveBoxOffice.runs.map((r) => r.year).join(', ') }})</template>.</p>
          <p v-else-if="archiveBoxOffice?.domesticTodayByRuns" class="box-office-footnote">Released {{ archiveBoxOffice.runs.length }} times ({{ archiveBoxOffice.runs.map((r) => r.year).join(', ') }}): each release is restated at its own year's ticket price.</p>
          <a v-if="archiveBoxOffice" class="box-office-link" :href="archiveBoxOffice.url" target="_blank" rel="noopener">Weekend by weekend at Box Office History <i class="bi bi-box-arrow-up-right"></i></a>
        </div>
        </DetailSection>
        <DetailSection v-if="productionCountries.length || narrativePlaces.length || filmingPlaces.length || settingPeriods.length" id="places" tile label="Places" tone="plain" :summary="placesSummary">
        <!-- Production countries (TMDB): whose film industry made it, which is
             a different fact from where the cameras were. Matt read "Made In"
             next to "Filmed In" and couldn't tell them apart (2026-09-08), so
             this uses the term IMDb and Letterboxd use. -->
        <div v-if="productionCountries.length" class="production-countries mb-3">
          <h4 class="sub">Countr<span v-if="productionCountries.length > 1">ies</span><span v-else>y</span> of Origin</h4>
          <p class="long-list mb-0">{{ productionCountries.join(' · ') }}</p>
        </div>

        <!-- Where the story is set and where it was shot (Wikidata, see
             places.js). Plain text and a search, no map: tapping "Paris"
             runs a Cinema Roll search (Matt, 2026-09-08). -->
        <div v-if="narrativePlaces.length" class="places mb-3">
          <h4 class="sub">Set In</h4>
          <p class="long-list mb-0">
            <a v-for="(place, index) in narrativePlaces" :key="`set-${index}`" class="link" @click.stop="searchFor(place, 'place')">
              {{ place }}<CountMark :count="placeCounts[place] || 1" /><span v-if="index !== narrativePlaces.length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>
        </div>
        <!-- When the story is set (settingTimes.js: Wikidata's "set in
             period" plus TMDB keywords like "1970s"). Matt, 2026-11-23:
             "add this as a field on the movie details page". Tapping one
             finds every film set then. -->
        <div v-if="settingPeriods.length" class="set-during mb-3">
          <h4 class="sub">Set During</h4>
          <p class="long-list mb-0">
            <a v-for="(period, index) in settingPeriods" :key="`period-${index}`" class="link" @click.stop="searchFor(period, 'setDuring')">
              {{ period }}<CountMark :count="periodCounts[period] || 1" /><span v-if="index !== settingPeriods.length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>
        </div>
        <div v-if="filmingPlaces.length" class="places mb-3">
          <h4 class="sub">Filmed In</h4>
          <p class="long-list mb-0">
            <a v-for="(place, index) in filmingPlaces" :key="`filmed-${index}`" class="link" @click.stop="searchFor(place, 'place')">
              {{ place }}<CountMark :count="placeCounts[place] || 1" /><span v-if="index !== filmingPlaces.length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>
        </div>
        </DetailSection>
        <DetailSection v-if="(topStructure(result).production_companies && topStructure(result).production_companies.length) || releasedBy.length" id="companies" tile label="Studios" tone="people" :summary="listSummary(studioNames, 3)">
        <!-- Production Companies -->
        <div v-if="topStructure(result).production_companies && topStructure(result).production_companies.length" class="production-companies mb-3">
          <h4>Production <span v-if="multipleEntries(turnArrayIntoList(topStructure(result).production_companies, 'name'))">Companies</span><span v-else>Company</span></h4>
          <p class="long-list">
            <a v-for="(productionCompany, index) in topStructure(result).production_companies" :key="index" class="link" @click.stop="searchFor(productionCompany.name, 'company')">
              {{productionCompany.name}}<CountMark :count="countStudios(productionCompany.name)" /><span v-if="index !== topStructure(result).production_companies.length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>
        </div>
        <!-- Who released it (distributors.js): TMDB lists makers only, so
             Janus Films never appeared here or in search (2026-11-03). -->
        <div v-if="releasedBy.length" class="released-by mb-3">
          <h4 class="sub">Released By</h4>
          <p class="long-list mb-0">
            <a v-for="(name, index) in releasedBy" :key="`released-${name}`" class="link" @click.stop="searchFor(name, 'company')">
              {{ name }}<CountMark :count="countStudios(name)" /><span v-if="index !== releasedBy.length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>
        </div>
        </DetailSection>
          </div>
        </div>

        <div class="detail-band">
          <p class="band-title">The crew</p>
        <DetailSection :expandable="crewOverflow.writers !== 0" v-if="writers.length" id="writers" label="Writers" tone="people" :summary="listSummary(writers, 3)">
          <template #summary><NameRow :people="people(writers)" @overflow="crewOverflow.writers = $event" @pick="searchFor($event, 'writer')" /></template>
        <!-- Writers -->
        <div v-if="writers.length" class="writers mb-3">
          <h4>Writer<span v-if="multipleEntries(writers)">s</span></h4>
          <p class="long-list">
            <a v-for="(name, index) in writers" :key="index" class="link" @click.stop="searchFor(name, 'writer')">
              {{name}}<CountMark :count="countCastCrew(name)" /><span v-if="index !== writers.length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>
        </div>
        </DetailSection>
        <DetailSection :expandable="crewOverflow.composers !== 0" v-if="getCrewMember('Composer').length" id="composers" label="Composer" tone="people" :summary="listSummary(getCrewMember('Composer'), 3)">
          <template #summary><NameRow :people="people(getCrewMember('Composer'))" @overflow="crewOverflow.composers = $event" @pick="searchFor($event, 'composer')" /></template>
        <!-- Composers -->
        <div v-if="getCrewMember('Composer').length" class="composers mb-3">
          <h4>Composer<span v-if="multipleEntries(getCrewMember('Composer'))">s</span></h4>
          <p class="long-list">
            <a v-for="(name, index) in getCrewMember('Composer')" :key="index" class="link" @click.stop="searchFor(name, 'composer')">
              {{name}}<CountMark :count="countCastCrew(name)" /><span v-if="index !== getCrewMember('Composer').length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>
        </div>
        </DetailSection>
        <!-- Who picked the songs (2026-12-14, musicCredits.js): TMDB's music
             supervisors, stored since the Score / Songs split. -->
        <DetailSection :expandable="crewOverflow.songs !== 0" v-if="getCrewMember('Music Supervisor', 'strict').length" id="songs" label="Songs" tone="people" :summary="listSummary(getCrewMember('Music Supervisor', 'strict'), 3)">
          <template #summary><NameRow :people="people(getCrewMember('Music Supervisor', 'strict'))" @overflow="crewOverflow.songs = $event" @pick="searchFor($event, 'composer')" /></template>
        <div class="songs mb-3">
          <h4>Music supervisor<span v-if="multipleEntries(getCrewMember('Music Supervisor', 'strict'))">s</span></h4>
          <p class="long-list">
            <a v-for="(name, index) in getCrewMember('Music Supervisor', 'strict')" :key="index" class="link" @click.stop="searchFor(name, 'composer')">
              {{name}}<CountMark :count="countCastCrew(name)" /><span v-if="index !== getCrewMember('Music Supervisor', 'strict').length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>
        </div>
        </DetailSection>
        <DetailSection :expandable="crewOverflow.cinematographers !== 0" v-if="getCrewMember('Photo').length" id="cinematographers" label="Visuals" tone="people" :summary="listSummary(getCrewMember('Photo'), 3)">
          <template #summary><NameRow :people="people(getCrewMember('Photo'))" @overflow="crewOverflow.cinematographers = $event" @pick="searchFor($event, 'photo')" /></template>
        <!-- Cinematographers -->
        <div v-if="getCrewMember('Photo').length" class="cinematographers mb-3">
          <h4>Cinematographer<span v-if="multipleEntries(getCrewMember('Photo'))">s</span></h4>
          <p class="long-list">
            <a v-for="(name, index) in getCrewMember('Photo')" :key="index" class="link" @click.stop="searchFor(name, 'photo')">
              {{name}}<CountMark :count="countCastCrew(name)" /><span v-if="index !== getCrewMember('Photo').length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>
        </div>
        </DetailSection>
        <DetailSection :expandable="crewOverflow.editors !== 0" v-if="getCrewMember('Editor').length" id="editors" label="Editors" tone="people" :summary="listSummary(getCrewMember('Editor'), 3)">
          <template #summary><NameRow :people="people(getCrewMember('Editor'))" @overflow="crewOverflow.editors = $event" @pick="searchFor($event, 'editor')" /></template>
        <!-- Editors -->
        <div v-if="getCrewMember('Editor').length" class="editors mb-3">
          <h4>Editor<span v-if="multipleEntries(getCrewMember('Editor'))">s</span></h4>
          <p class="long-list">
            <a v-for="(name, index) in getCrewMember('Editor')" :key="index" class="link" @click.stop="searchFor(name, 'editor')">
              {{name}}<CountMark :count="countCastCrew(name)" /><span v-if="index !== getCrewMember('Editor').length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>
        </div>
        </DetailSection>
        <DetailSection :expandable="crewOverflow.producers !== 0" v-if="getCrewMember('Producer').length" id="producers" label="Producers" tone="people" :summary="listSummary(getCrewMember('Producer'), 3)">
          <template #summary><NameRow :people="people(getCrewMember('Producer'))" @overflow="crewOverflow.producers = $event" @pick="searchFor($event, 'producer')" /></template>
        <!-- Producers -->
        <div v-if="getCrewMember('Producer').length" class="producers mb-3">
          <h4>Producer<span v-if="multipleEntries(getCrewMember('Producer'))">s</span></h4>
          <p class="long-list">
            <a v-for="(name, index) in getCrewMember('Producer')" :key="index" class="link" @click.stop="searchFor(name, 'producer')">
              {{name}}<CountMark :count="countCastCrew(name)" /><span v-if="index !== getCrewMember('Producer').length - 1">&nbsp;&nbsp;</span>
            </a>
          </p>
        </div>
        </DetailSection>
        </div>

        <div class="detail-band detail-band--last">
        <!-- "Best in <span>" leads with the time span (2026-09-30, second try:
               "on the date this movie was released, it was the best movie that
               had come out for six weeks"). lastHigherRatedMovie is the most
               recently RELEASED earlier film you rated higher; the poster is it.
               Third try, same day: the sentence reads "The best movie released
               since E.T., 6 years prior." A tie doesn't end the run. Fourth
               tweak: the "Best in 6 years" label is gone — just the sentence.
               Fifth move (2026-10-04): out of the top panel into a folded tile —
               "it doesn't need to be this prominently featured". Closed, the
               film and the span; open, the sentence and the poster. Sixth
               (2026-10-04, same night): alone on a line under Letterboxd and
               Tags it looked lopsided — "move the best since message lower" —
               so it's a plain row at the foot of the page, above Artwork. -->
        <!-- The fingerprint in full (Matt, 2026-11-29: "more detail about the
             glyph further down in a pane somewhere ... closest glyphs"). The
             glyph itself is the score tile's background; this folded row
             holds the breakdown, the rewatch switch and the closest films. -->
        <DetailSection v-if="fingerprintSummary" id="fingerprint" label="Fingerprint" tone="you" :summary="fingerprintSummary">
          <RatingFingerprint :entry="previousEntry" />
        </DetailSection>
        <DetailSection v-if="lastHigherRatedMovie" id="best-since" label="Best since" tone="you" :summary="bestSinceSummary">
          <button type="button" class="best-since-row" @click="navigateToMovie(lastHigherRatedMovie.movie.id)">
            <img
              v-if="getPosterPath(lastHigherRatedMovie)"
              :src="`https://image.tmdb.org/t/p/w154${getPosterPath(lastHigherRatedMovie)}`"
              :alt="lastHigherRatedMovie.movie.title"
              class="best-since-thumb">
            <span class="best-since-text">
              The best movie released since
              <strong>{{ lastHigherRatedMovie.movie.title }}</strong>, {{ bestSinceSpan }} prior.
            </span>
            <i class="bi bi-chevron-right best-since-chevron"></i>
          </button>
        </DetailSection>
        <DetailSection id="artwork" label="Artwork" tone="plain" :summary="'Choose another poster or backdrop'">
        <!-- Choose Alternate Poster & Backdrop Section -->
        <div class="alternate-media-section">
          <div class="text-center mb-3 d-flex justify-content-center gap-2">
            <button class="btn btn-sm btn-secondary" @click="togglePosterOptions">
              {{ showPosterOptions ? 'Hide' : 'Choose' }} Alternate Poster
            </button>
            <button class="btn btn-sm btn-secondary" @click="toggleBackdropOptions">
              {{ showBackdropOptions ? 'Hide' : 'Choose' }} Alternate Backdrop
            </button>
          </div>

          <!-- Poster Options Grid -->
          <div v-if="showPosterOptions">
            <div v-if="loadingPosters" class="text-center">
              <div class="spinner-border text-light" role="status">
                <span class="visually-hidden">Loading...</span>
              </div>
            </div>
            <div v-else-if="posterOptions.length === 0" class="text-center text-light">
              <p>No alternate posters available for this movie.</p>
            </div>
            <template v-else>
              <p class="poster-options-count">{{ posterOptions.length }} {{ posterOptions.length === 1 ? 'poster' : 'posters' }}</p>
              <div class="poster-options-grid">
                <div v-for="(poster, index) in shownPosterOptions" :key="poster.file_path"
                     class="poster-option"
                     :class="{ 'selected': isSelectedPoster(poster.file_path) }"
                     @click="selectPoster(poster.file_path)">
                  <img :src="`https://image.tmdb.org/t/p/w185${poster.file_path}`"
                       loading="lazy"
                       decoding="async"
                       :alt="`Poster option ${index + 1}`">
                </div>
              </div>
              <!-- The grid grows with the page; this marker under the last
                   row brings the next posters in as it nears the screen
                   (report 2026-12-04: "Show more" in a small scrolling box
                   stacked them awkwardly). -->
              <div v-if="morePosterOptions > 0"
                   ref="posterSentinel"
                   class="poster-options-sentinel"
                   aria-hidden="true"></div>
            </template>
          </div>

          <!-- Backdrop Options Grid -->
          <div v-if="showBackdropOptions">
            <div v-if="loadingBackdrops" class="text-center">
              <div class="spinner-border text-light" role="status">
                <span class="visually-hidden">Loading...</span>
              </div>
            </div>
            <div v-else-if="backdropOptions.length === 0" class="text-center text-light">
              <p>No alternate backdrops available for this movie.</p>
            </div>
            <div v-else class="backdrop-options-grid">
              <div v-for="(backdrop, index) in backdropOptions" :key="index"
                   class="backdrop-option"
                   :class="{ 'selected': isSelectedBackdrop(backdrop.file_path) }"
                   @click="selectBackdrop(backdrop.file_path)">
                <img :src="`https://image.tmdb.org/t/p/w780${backdrop.file_path}`"
                     :alt="`Backdrop option ${index + 1}`">
              </div>
            </div>
          </div>
        </div>
        </DetailSection>
        </div>
      </div>
    </div>

    <!-- Loading state -->
    <div v-else class="loading-container">
      <div class="spinner-border text-light" role="status">
        <span class="visually-hidden">Loading...</span>
      </div>
    </div>
  </div>
</template>

<script>
import { spineMixin } from '../utils/spine.js';
import { goTo } from '../utils/nativeShell.js';
import { navigationTarget, backOrFallback } from '../utils/navigationTarget.js';
import { formatScore } from '../assets/javascript/formatScore.js';
import axios from 'axios';
import ToggleableRating from './ToggleableRating.vue';
import FriendsWhoSaw, { FRIEND_PROFILE_MAX_AGE_MS } from './FriendsWhoSaw.vue';
import { clubLinesFor } from '../assets/javascript/friendReviews.js';
import DetailSection from './DetailSection.vue';
import ScoreFingerprint from './ScoreFingerprint.vue';
import RatingFingerprint from './RatingFingerprint.vue';
import { entryFingerprint } from '../assets/javascript/entryFingerprint.js';
import { fingerprintBrief } from '../assets/javascript/ratingFingerprint.js';
import { criticRoleLabel, criticByline, criticsSummary } from '../assets/javascript/criticReviews.js';
import { fetchCriticReviews, criticErrorMessage } from '../utils/criticReviewsRequest.js';
import { cinemaScoreReading, CINEMASCORE_SITE } from '../assets/javascript/cinemaScore.js';
import { fetchCinemaScore } from '../utils/cinemaScoreRequest.js';
import { fetchArchiveFilm } from '../utils/boxOfficeHistoryRequest.js';
import { archiveFacts, archiveSummary, todaysDollarsLabel, todaysBudgetLabel, budgetToday, DOLLARS_EXPLANATION } from '../assets/javascript/boxOfficeHistory.js';
import NameRow from './NameRow.vue';
import FollowPeopleSheet from './FollowPeopleSheet.vue';
import { formatMoneyShort } from '../assets/javascript/formatMoney.js';
import { getRating, getAllRatings } from "../assets/javascript/GetRating.js";
import { buildPrompt, claudeChatUrl } from "../assets/javascript/claudeChat.js";
import { watchNumbersFor, watchNumberOf, ordinalSuffix } from "../assets/javascript/watchNumbers.js";
import ErrorLogService from "../services/ErrorLogService.js";
import LetterboxdUrlService from '../services/LetterboxdUrlService.js';
import { normalizedRatingToStars } from '../assets/javascript/starRating.js';
import { myLetterboxdReviews, letterboxdFilm, freshenMyLetterboxd } from '../utils/letterboxdData.js';
import { importedViewingIndex } from '../assets/javascript/letterboxdImport.js';
import { starsFor, compactCount, watchedDateLabel, letterboxdTileState, relogStarsChange } from '../assets/javascript/letterboxdFormat.js';
import { computeFlatKeywords } from '../utils/keywords.js';
import { buildTagSuggestions, canCreateNewTag } from '../utils/tags.js';
import { awardCategoryNameMap, categoriesForYear } from '../assets/javascript/personalAwardsCategories.js';
import { friendAwardsForMovie, friendAwardsSummary } from '../assets/javascript/awardsShare.js';
import { findOtherAwardsForMovie } from '../assets/javascript/otherAwards.js';
import { sortByAcademyCategoryOrder } from '../assets/javascript/academyAwards.js';
import { awardNameWithThe } from '../assets/javascript/personalAwards.js';
import { warmImageCache, posterUrl, backdropUrl } from '../assets/javascript/offlinePosterCache.js';
import { duoBook } from '../utils/duo.js';
import { createPosterScroll } from '../assets/javascript/duoPosterScroll.js';
import { orderPosterOptions, userLanguageFrom, POSTER_FIRST_PAGE, POSTER_PAGE_STEP } from '../assets/javascript/posterOptions.js';
import { countDirectors, countCastCrew, countGenres, countKeywords, countStudios, countPlaces } from '../assets/javascript/entityCounts.js';
import { periodNames, countPeriods } from '../assets/javascript/settingTimes.js';
import { distributorsFor, studioNamesFor } from '../assets/javascript/distributors.js';
import { placeNames, PLACE_TYPES } from '../assets/javascript/places.js';
import { genreIdFor } from '../assets/javascript/tmdbGenres.js';
import { WRITER_JOBS } from '../assets/javascript/personRoleGroups.js';
import CountMark from './CountMark.vue';
import { trackEvent } from '../utils/usage.js';

export default {
  mixins: [spineMixin],
  name: 'MovieDetail',
  components: {
    CountMark,
    NameRow,
    FollowPeopleSheet,
    ToggleableRating,
    FriendsWhoSaw,
    DetailSection,
    ScoreFingerprint,
    RatingFingerprint
  },
  data () {
    return {
      movie: null,
      result: null, // Will be constructed from movie data
      previousEntry: null,
      scoreView: 'rating', // which step of the score tile's tap cycle is showing
      letterboxdReviews: [],
      letterboxdFilmStats: null,
      showLetterboxdReviews: false,
      getAllRatings,
      isLoading: false,
      showPosterOptions: false,
      loadingPosters: false,
      posterOptions: [],
      postersShown: POSTER_FIRST_PAGE,
      showBackdropOptions: false,
      loadingBackdrops: false,
      backdropOptions: [],
      isEditingKeywords: false,
      keywordInput: '',
      isEditingTags: false,
      tagInputs: {},
      expandedViewingKeys: {},
      // Critics row: idle until opened, then loading → ready | failed | error.
      critics: { tmdbId: null, state: 'idle', reviews: [], message: '' },
      // CinemaScore, looked up alongside the critics: null until known.
      cinemaScore: { tmdbId: null, score: null },
      // Box Office History: the film's domestic run, for the Box office tile.
      // (Each viewing's "#1 the weekend of …" line went 2026-11-11: it read
      // as this film's own rank, out of place under the score.)
      archive: { tmdbId: null, film: null },
      cinemaScoreSite: CINEMASCORE_SITE,
      // The cast line: one line of whole names until "+N more" is tapped.
      castExpanded: false,
      followSheetOpen: false,
      relogStars: null,
      // Per crew row, how many names its NameRow clips; 0 means the row has
      // nothing more to open and loses its chevron.
      crewOverflow: {}
    };
  },
  created () {
    // Hide main header for this page
    this.$store.commit('setShowHeader', false);

    // Scroll to top when entering movie detail page
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;

    // Get movie data from route parameter - don't await to render immediately
    const tmdbId = this.$route.params.tmdbId;
    this.loadMovieData(tmdbId);

    // A back that never landed must not leave the spinner turning when the
    // app comes back to the front.
    window.addEventListener('pageshow', this.clearBackSpinner);
    document.addEventListener('visibilitychange', this.clearBackSpinner);
    // Written a review in the Letterboxd app and come back: fetch it.
    document.addEventListener('visibilitychange', this.freshenLetterboxd);
  },

  beforeUnmount () {
    this.posterScroll?.stop();
    // Show header again when leaving this page
    this.$store.commit('setShowHeader', true);
    window.removeEventListener('pageshow', this.clearBackSpinner);
    document.removeEventListener('visibilitychange', this.clearBackSpinner);
    document.removeEventListener('visibilitychange', this.freshenLetterboxd);
    this.stopPosterSentinel();
  },
  watch: {
    shownPosterOptions () {
      this.$nextTick(this.watchPosterSentinel);
    },
    showPosterOptions () {
      this.$nextTick(this.watchPosterSentinel);
    },
    'movie.id': {
      immediate: true,
      handler (id) {
        this.loadArchiveBoxOffice(id);
      }
    },
    // The page asks for fresh club data itself (report, 2026-11-07: a
    // friend-log push opened the film and their score only appeared after
    // leaving and coming back). Since 2026-10-06 FriendsWhoSaw only mounts
    // once a friend's rating is ALREADY in memory, so its own fetch can't be
    // what brings a brand-new rating in: the copy in hand predates the log,
    // the panel stays hidden, and nothing asks. Keyed on the film and the
    // roster (the user key resolves after mount on a cold start); repeats
    // inside five minutes are no-ops in ensureClubData.
    clubFetchKey: {
      immediate: true,
      handler () {
        this.$store.dispatch('ensureClubData', { maxAgeMs: FRIEND_PROFILE_MAX_AGE_MS });
        // Here too, not only in FriendsWhoSaw: a friend who only REVIEWED the
        // film is what makes the club panel (and FriendsWhoSaw) mount.
        this.$store.dispatch('ensureFriendLetterboxd');
      }
    },
    '$route.params.tmdbId': {
      handler (newId) {
        this.isLoading = false;
        if (newId) {
          // Scroll to top
          document.documentElement.scrollTop = 0;
          document.body.scrollTop = 0;
          // The open iPhone Duo's right-hand page is its own scroller.
          const page = this.$el?.querySelector?.('.movie-content');
          if (page) page.scrollTop = 0;
          // Reload movie data for new movie
          this.loadMovieData(newId);
        }
      }
    }
  },
  computed: {
    // What you do with a film, as the bands of the Duo's column (utils/spine.js).
    spineButtons () {
      if (!this.result) return [];
      const connected = !!this.$store.state.settings?.letterboxdConnected;
      const tile = connected ? this.letterboxdTile : 'log';
      const logLabel = { log: 'Log it', 'log-again': 'Log again', logged: 'Logged' }[tile] || 'Log it';
      return [
        { id: 'rate', label: 'Add rating', icon: 'bi-plus-circle', action: () => this.rateMedia(this.topStructure(this.result)) },
        connected ? { id: 'log', label: logLabel, icon: tile === 'logged' ? 'bi-check2-circle' : 'bi-journal-plus', action: () => this.logOnLetterboxd() } : null,
        { id: 'wikipedia', label: 'Wikipedia', icon: 'bi-wikipedia', action: () => this.goToWikipedia() },
        { id: 'talk', label: 'Talk it over', icon: 'bi-chat-dots', action: () => this.talkItOver() },
        { id: 'web', label: 'Web', icon: 'bi-diagram-3', action: () => this.openWeb() }
      ];
    },
    duoPosterPath () {
      // Only on the open phone held wide; folded or upright, the page is every phone's.
      return duoBook() ? (this.getPosterPath(this.result) || null) : null;
    },
    shownPosterOptions () {
      return this.posterOptions.slice(0, this.postersShown);
    },
    morePosterOptions () {
      return Math.max(0, this.posterOptions.length - this.postersShown);
    },
    importedViewing () {
      const ratings = this.previousEntry?.ratings;
      const index = importedViewingIndex(ratings);
      return index < 0 ? null : { index, rating: ratings[index] };
    },
    // 'log' | 'log-again' | 'logged' — see letterboxdTileState.
    letterboxdTile () {
      const movie = this.topStructure(this.result);
      if (!movie) return 'log';
      const overrides = this.$store.state.settings.letterboxdOverrides || {};
      const overrideKey = `${movie.title.toLowerCase().replace(/[^a-z0-9]/g, '')}_${this.getYear(this.result)}`;
      return letterboxdTileState({
        diaryNode: this.$store.state.letterboxdReviews?.[movie.id],
        overridden: Boolean(overrides[overrideKey]),
        latestViewingDay: LetterboxdUrlService.toLocalISODate(this.mostRecentRating(this.result)?.date)
      });
    },

    letterboxdTileLabel () {
      return { log: 'Log on Letterboxd', 'log-again': 'Log this viewing on Letterboxd', logged: 'View movie on Letterboxd' }[this.letterboxdTile];
    },

    // The film's latest viewing is already in the diary, but dates can't
    // see everything (a manual override, two viewings one day), so the
    // Letterboxd tile keeps a way to log another.
    canRelog () {
      return Boolean(this.$store.state.settings.letterboxdConnected) && this.letterboxdTile === 'logged';
    },

    letterboxdWrittenReviews () {
      return this.letterboxdReviews.filter((review) => review.review);
    },
    // One-line summaries for the folded sections (DetailSection).
    letterboxdSummary () {
      const reviews = this.letterboxdWrittenReviews;
      if (!reviews.length) return this.letterboxdFilmLine || (this.canRelog ? 'In your diary' : '');
      const latest = reviews[0];
      const when = latest.watchedDate ? watchedDateLabel(latest.watchedDate) : '';
      return reviews.length === 1 ? `Your review${when ? `, ${when}` : ''}` : `${reviews.length} reviews${when ? `, latest ${when}` : ''}`;
    },
    tagsSummary () {
      return this.listSummary(this.sortedTags, 4) || 'No tags yet';
    },
    directorNames () {
      return this.getCrewMember('Director', 'strict');
    },
    // Who from this film can be followed for new-film pushes: directors,
    // writers, the top of the cast, composer, cinematographer, editor. The
    // library keeps people by name; an id rides along when the record has one
    // and FollowBell looks the rest up on TMDB.
    followCandidates () {
      const movie = this.topStructure(this.result) || {};
      const crew = Array.isArray(movie.crew) ? movie.crew : [];
      const cast = Array.isArray(movie.cast) ? movie.cast : [];
      const rows = [];
      const byName = new Map();
      const add = (member, role) => {
        const name = String(member?.name || '').trim();
        if (!name) return;
        const known = byName.get(name);
        if (known) {
          if (!known.roles.includes(role)) known.roles.push(role);
          return;
        }
        const id = member.id == null || !Number.isFinite(Number(member.id)) ? null : Number(member.id);
        const row = { name, id, roles: [role] };
        byName.set(name, row);
        rows.push(row);
      };
      crew.filter((member) => member?.job === 'Director').forEach((member) => add(member, 'Director'));
      crew.filter((member) => WRITER_JOBS.includes(member?.job)).forEach((member) => add(member, 'Writer'));
      cast.slice(0, 15).forEach((member) => add(member, 'Cast'));
      const jobs = { 'Original Music Composer': 'Composer', Composer: 'Composer', 'Director of Photography': 'Cinematographer', Editor: 'Editor' };
      crew.forEach((member) => { if (jobs[member?.job]) add(member, jobs[member.job]); });
      return rows;
    },
    castPeople () {
      const cast = this.topStructure(this.result)?.cast || [];
      return this.people(cast.map((member) => member.name));
    },
    criticsRowSummary () {
      return criticsSummary(this.critics.state, this.critics.reviews);
    },
    awardsSummary () {
      const parts = [];
      const categories = (list) => list.map((award) => award.category);
      if (this.personalAwardWins.length) parts.push(`${this.personalAwardSectionTitle}: ${categories(this.personalAwardWins).join(', ')}`);
      else if (this.personalAwardNominations.length) parts.push(`${this.personalAwardSectionTitle}: ${this.personalAwardNominations.length} nomination${this.personalAwardNominations.length === 1 ? '' : 's'}`);
      const club = friendAwardsSummary(this.friendAwards);
      if (club) parts.push(club);
      if (this.academyAwardWins.length) parts.push(`Oscars: ${categories(this.academyAwardWins).join(', ')}`);
      else if (this.academyAwardNominations.length) parts.push(`Oscars: ${this.academyAwardNominations.length} nomination${this.academyAwardNominations.length === 1 ? '' : 's'}`);
      if (this.otherAwardWins.length) parts.push(`${this.otherAwardWins.length} other win${this.otherAwardWins.length === 1 ? '' : 's'}`);
      else if (this.otherAwardNominations.length) parts.push(`${this.otherAwardNominations.length} other nomination${this.otherAwardNominations.length === 1 ? '' : 's'}`);
      return parts.join(' · ');
    },
    boxOfficeSummary () {
      const parts = [];
      if (this.archiveBoxOffice) {
        parts.push(archiveSummary(this.archiveBoxOffice));
        if (this.movieBudget) parts.push(`${formatMoneyShort(this.movieBudget)} budget`);
        return parts.join(' · ');
      }
      if (this.movieBudget) parts.push(`${formatMoneyShort(this.movieBudget)} budget`);
      if (this.movieRevenue) parts.push(`${formatMoneyShort(this.movieRevenue)} box office`);
      return parts.join(' · ');
    },
    // What Box Office History knows about this film (null until it answers,
    // or when it has nothing): the domestic run as reported at the time.
    archiveBoxOffice () {
      return this.archive.tmdbId === this.movie?.id ? archiveFacts(this.archive.film) : null;
    },
    archiveTodaysDollars () {
      return todaysDollarsLabel(!!this.archiveBoxOffice?.domesticTodayByRuns);
    },
    archiveBudgetLabel () {
      return todaysBudgetLabel();
    },
    dollarsExplanation () {
      return DOLLARS_EXPLANATION;
    },
    archiveBudgetToday () {
      const today = budgetToday(this.movieBudget, this.archiveBoxOffice?.year);
      return today && Math.round(today) !== Math.round(this.movieBudget) ? today : null;
    },
    // Companies that released the film without making it (distributors.js).
    releasedBy () {
      const movie = this.result ? this.topStructure(this.result) : null;
      return movie ? distributorsFor(movie) : [];
    },
    // The Studios tile's closed summary: makers, then releasers.
    studioNames () {
      const movie = this.result ? this.topStructure(this.result) : null;
      return movie ? studioNamesFor(movie) : [];
    },
    placesSummary () {
      const parts = [];
      if (this.productionCountries.length) parts.push(this.productionCountries.join(', '));
      if (this.narrativePlaces.length) parts.push(`set in ${this.listSummary(this.narrativePlaces, 2)}`);
      if (this.settingPeriods.length) parts.push(`during ${this.listSummary(this.settingPeriods, 2)}`);
      if (this.filmingPlaces.length) parts.push(`filmed in ${this.listSummary(this.filmingPlaces, 2)}`);
      return parts.join(' · ');
    },
    letterboxdFilmUrl () {
      const slug = this.letterboxdFilmStats?.slug;
      return slug ? `https://letterboxd.com/film/${slug}/` : null;
    },
    // "★ 4.32 · 1.3M ratings · 61K fans" — only when the sweep has a rating.
    letterboxdFilmLine () {
      const stats = this.letterboxdFilmStats;
      if (!stats || stats.missing || !Number.isFinite(stats.rating)) return null;
      const parts = [`★ ${stats.rating.toFixed(2)}`];
      const ratings = compactCount(stats.ratingCount);
      if (ratings) parts.push(`${ratings} ratings`);
      const fans = compactCount(stats.fans);
      if (fans && stats.fans > 0) parts.push(`${fans} fans`);
      return parts.join(' · ');
    },
    // Names wherever back will actually land, so the link can't lie.
    backLabel () {
      const back = this.$router?.options?.history?.state?.back;
      if (back && !back.startsWith('/movie/') && back !== this.$route?.fullPath) {
        return this.$router?.resolve?.(back)?.meta?.title || 'Back';
      }
      return 'Home';
    },
    overallRank () {
      // Optional-chained: test mounts (and early lifecycle) may lack the
      // getter; the badge simply doesn't render then.
      // Shorts by the setting (store's rankedLibrary), so a short with
      // shorts off has no rank rather than one counting hidden films.
      const rank = this.$store?.getters?.overallRankByDbKey?.get?.(this.result?.dbKey);
      return rank > 0 ? rank : null;
    },
    ordinalRank () {
      const n = this.overallRank;
      if (!n) return '';
      const suffix = (n % 10 === 1 && n % 100 !== 11) ? 'st' : (n % 10 === 2 && n % 100 !== 12) ? 'nd' : (n % 10 === 3 && n % 100 !== 13) ? 'rd' : 'th';
      return `${n}${suffix}`;
    },
    // Reads the locally-cached, already-normalized FULL Academy Awards
    // dataset (state.allAcademyAwards, fetched once at initializeDB — see
    // CLAUDE.md's "Full Academy Awards Dataset, Cached Locally") instead of
    // a live per-movie network call this page used to make on every visit.
    // Compared as strings on both sides — the API's `tmdb` field is a
    // numeric-looking string, and string comparison sidesteps any
    // Number()-coercion edge case (same reasoning as
    // connectionsGenerator.js's buildAcademyWinsByTmdbId, which hits this
    // exact same dataset). Being a plain computed (derived from this.movie
    // + the store) also structurally eliminates the stale-data-across-
    // navigation bug the old manually-managed `data().awardsData` field
    // used to need an explicit reset for — there's nothing to reset now.
    awardsForMovie () {
      if (!this.movie) return [];
      const movieId = String(this.movie.id);
      return (this.$store.state.allAcademyAwards || []).filter((award) => String(award.tmdb) === movieId);
    },
    academyAwardWins () {
      return sortByAcademyCategoryOrder(this.awardsForMovie.filter((award) => award.isWinner));
    },
    academyAwardNominations () {
      return sortByAcademyCategoryOrder(this.awardsForMovie.filter((award) => !award.isWinner));
    },
    // TMDB's /movie/{id} response already includes budget/revenue (both USD,
    // 0 meaning "not available" - TMDB doesn't distinguish that from a
    // genuinely free production), and AddRating.js now stores them alongside
    // everything else it already pulls from that same response - no extra
    // network call. Only movies rated/re-rated after that change have these
    // fields locally; older entries just render nothing here (same
    // graceful-degradation convention every other optional section on this
    // page already follows, e.g. Cast/Keywords/Production Companies).
    movieBudget () {
      return this.movie?.budget || 0;
    },
    movieRevenue () {
      return this.movie?.revenue || 0;
    },
    hasBoxOfficeInfo () {
      return this.movieBudget > 0 || this.movieRevenue > 0 || !!this.archiveBoxOffice;
    },
    productionCountries () {
      return (this.movie?.production_countries || [])
        .map((country) => country?.name)
        .filter(Boolean);
    },
    narrativePlaces () {
      return placeNames(this.movie, PLACE_TYPES.NARRATIVE);
    },
    filmingPlaces () {
      return placeNames(this.movie, PLACE_TYPES.FILMING);
    },
    // (N) badges like the keyword ones: how many films in the library touch
    // the place, either way.
    placeCounts () {
      return countPlaces(this.allEntriesWithFlatKeywordsAdded, this.showShorts);
    },
    settingPeriods () {
      return periodNames(this.movie);
    },
    // (N) marks for Set During, over the same films a tap would search.
    periodCounts () {
      return this.settingPeriods.length ? countPeriods(this.$store.getters.allMediaAsArray || [], this.showShorts) : {};
    },
    // My personal awards (PersonalAwardsModal.vue) — settings.personalAwards is
    // keyed by year, each year holding { categories: { <key>: { nominees, winner } } }.
    // Nominees/winner are "minimal" objects (convertNomineeToMinimal) carrying
    // movieId (a TMDB id, matching this.movie.id) plus a person's `name` when the
    // category is person-shaped (director/acting). Scans every year rather than
    // just the movie's release year because a personal award year can honor films
    // from more than one calendar year (see getMoviesForYear's own eligibility logic).
    personalAwardsByResult () {
      const empty = { wins: [], nominations: [] };
      if (!this.movie) return empty;

      const personalAwards = this.$store.state.settings?.personalAwards || {};
      const categoryNames = awardCategoryNameMap(personalAwards);
      const wins = [];
      const nominations = [];

      Object.keys(personalAwards)
        .sort((a, b) => Number(b) - Number(a))
        .forEach((year) => {
          const categories = personalAwards[year]?.categories || {};
          // The awards page's order (report, 2026-10-16: "best picture is
          // always at the top"), not Firebase's alphabetical key order, which
          // put Best Actor first. A key nothing lists any more goes last.
          const listed = categoriesForYear(personalAwards[year]).map((category) => category.key);
          const ordered = [
            ...listed.filter((key) => key in categories),
            ...Object.keys(categories).filter((key) => !listed.includes(key))
          ];
          ordered.forEach((categoryKey) => {
            const categoryData = categories[categoryKey];
            if (!categoryData) return;

            // Resolves custom awards too — an honorary award invented for
            // one year still has to name itself on the film that won it.
            const categoryName = categoryNames[categoryKey] || categoryKey;
            const matchingNominees = (categoryData.nominees || []).filter((nominee) => nominee && nominee.movieId === this.movie.id);
            const winner = categoryData.winner;
            const winnerMatches = Boolean(winner && winner.movieId === this.movie.id);
            const entry = (names) => ({
              id: `${year}-${categoryKey}`,
              year,
              category: categoryName,
              names: names.length ? names : null
            });

            // The winner is ONE nominee. A co-star nominated beside them from
            // the same film lost, so they go under Nominated (report,
            // 2026-10-25: The Great Escape credited Attenborough with
            // Garner's Supporting Actor win). Matched by name, as
            // awardsShare.js does.
            if (winnerMatches) {
              wins.push(entry(winner.name ? [winner.name] : []));
              const losers = matchingNominees
                .filter((nominee) => nominee.name && nominee.name !== winner.name)
                .map((nominee) => nominee.name);
              if (losers.length) nominations.push(entry(losers));
            } else if (matchingNominees.length) {
              nominations.push(entry(matchingNominees.map((nominee) => nominee.name).filter(Boolean)));
            }
          });
        });

      return { wins, nominations };
    },
    personalAwardWins () {
      return this.personalAwardsByResult.wins;
    },
    /** Every club member's awards for this film, from their published profiles. */
    friendAwards () {
      return friendAwardsForMovie(this.$store.getters?.filmClubFriends || [], this.movie?.id);
    },
    personalAwardNominations () {
      return this.personalAwardsByResult.nominations;
    },
    // "Other" (non-Oscar) major ceremonies — see assets/javascript/otherAwards.js.
    // Statically bundled data (title + release year, no TMDB id available from the
    // source), matched against this movie by normalized title + year.
    otherAwardsForMovie () {
      if (!this.movie) return { wins: [], nominations: [] };
      return findOtherAwardsForMovie(this.movie);
    },
    otherAwardWins () {
      return this.otherAwardsForMovie.wins;
    },
    otherAwardNominations () {
      return this.otherAwardsForMovie.nominations;
    },
    // The user's configured personal award name (settings.personalAwardName,
    // default 'Oscar') — same grammar helper Home.vue/PersonalAwardsModal.vue
    // use, so this section's heading says e.g. "The Groskers" instead of a
    // hardcoded name.
    personalAwardSectionTitle () {
      return awardNameWithThe(this.$store.state.settings?.personalAwardName);
    },
    sortedFlatKeywords () {
      if (!this.topStructure(this.result)?.flatKeywords) return [];
      return [...this.topStructure(this.result).flatKeywords].sort((a, b) => {
        const countA = this.keywordCounts[a] || 0;
        const countB = this.keywordCounts[b] || 0;
        return countB - countA;
      });
    },
    keywordCounts () {
      return countKeywords(this.allEntriesWithFlatKeywordsAdded, this.showShorts);
    },
    viewingTags () {
      // Unique viewing-tags across all ratings of this movie.
      if (!this.result || !this.result.ratings) return [];

      const allTags = this.result.ratings
        .flatMap(rating => rating.tags || [])
        .map(tag => tag.title)
        .filter(Boolean);

      return [...new Set(allTags)];
    },
    sortedTags () {
      if (!this.viewingTags || !this.viewingTags.length) return [];
      return [...this.viewingTags].sort((a, b) => {
        const countA = this.tagCounts[a] || 0;
        const countB = this.tagCounts[b] || 0;
        return countB - countA;
      });
    },
    tagCounts () {
      const counts = {};

      // Count how many times each tag appears across all movies in the database
      this.allEntriesWithFlatKeywordsAdded.forEach((result) => {
        if (!result.ratings) return;

        const tags = result.ratings
          .flatMap(rating => rating.tags || [])
          .map(tag => tag.title)
          .filter(Boolean);

        tags.forEach((tag) => {
          if (counts[tag]) {
            counts[tag]++;
          } else {
            counts[tag] = 1;
          }
        });
      });

      return counts;
    },

    trimmedKeywordInput () {
      return (this.keywordInput || '').trim();
    },

    orderedRatingsForEditor () {
      if (!this.result || !Array.isArray(this.result.ratings)) return [];
      // Most-recent first; stable index-based key so list reorders don't break v-for state.
      return this.result.ratings
        .map((rating, index) => ({ ...rating, _editorKey: `viewing-${index}`, _originalIndex: index }))
        .sort((a, b) => {
          const dateA = a.date ? new Date(a.date).getTime() : 0;
          const dateB = b.date ? new Date(b.date).getTime() : 0;
          return dateB - dateA;
        });
    },

    viewingTagVocabularyTitles () {
      const tagsByCategory = this.$store.state.settings && this.$store.state.settings.tags;
      const viewingTags = tagsByCategory && tagsByCategory['viewing-tags'];
      if (!viewingTags) return [];
      return Object.values(viewingTags)
        .map((t) => t && t.title)
        .filter(Boolean);
    },

    currentKeywordsLowercase () {
      return new Set(this.sortedFlatKeywords.map((k) => k.toLowerCase()));
    },

    keywordSuggestions () {
      const query = this.trimmedKeywordInput.toLowerCase();
      if (!query) return [];
      const currentSet = this.currentKeywordsLowercase;
      return Object.keys(this.keywordCounts)
        .filter((name) => name.toLowerCase().includes(query) && !currentSet.has(name.toLowerCase()))
        .sort((a, b) => (this.keywordCounts[b] || 0) - (this.keywordCounts[a] || 0))
        .slice(0, 10)
        .map((name) => ({ name, count: this.keywordCounts[name] || 0 }));
    },

    canCreateTypedKeyword () {
      const typed = this.trimmedKeywordInput;
      if (!typed) return false;
      if (this.currentKeywordsLowercase.has(typed.toLowerCase())) return false;
      const existsInLibrary = Object.keys(this.keywordCounts).some(
        (name) => name.toLowerCase() === typed.toLowerCase()
      );
      return !existsInLibrary;
    },

    // Count computed properties for proper tracking
    allEntriesWithFlatKeywordsAdded () {
      return this.$store.getters.allMediaAsArray.map((result) => {
        return {
          ...result,
          movie: {
            ...result.movie,
            flatKeywords: this.computeFlatKeywords(result.movie)
          }
        }
      });
    },

    // Whether short films (<=40min) count toward the badges below — mirrors
    // Home.vue's showShorts computed exactly (same default) so a badge's
    // number matches what clicking through to Home's filtered grid actually
    // shows, regardless of the "Include short films" setting.
    showShorts () {
      const value = this.$store.state.settings?.includeShorts;
      return typeof value === 'boolean' ? value : false;
    },

    /**
     * Every writing credit on this film, in credit order, one entry per person.
     *
     * Matched against WRITER_JOBS rather than the word "Writer", which is the
     * job title more than half the library has never carried. Deduped by name
     * because a novelist who also wrote the screenplay holds two credits and is
     * still one writer.
     */
    writers () {
      const crew = this.topStructure(this.result)?.crew;
      if (!Array.isArray(crew)) return [];
      const names = crew
        .filter((member) => WRITER_JOBS.includes(member?.job))
        .map((member) => member.name);
      return [...new Set(names)];
    },

    countsDirectors () {
      return countDirectors(this.allEntriesWithFlatKeywordsAdded, this.showShorts);
    },

    countsCastCrew () {
      return countCastCrew(this.allEntriesWithFlatKeywordsAdded, this.showShorts);
    },

    countsGenres () {
      return countGenres(this.allEntriesWithFlatKeywordsAdded, this.showShorts);
    },

    countsStudios () {
      return countStudios(this.allEntriesWithFlatKeywordsAdded, this.showShorts);
    },

    lastHigherRatedMovie () {
      // Get the current movie's release date and rating
      const currentReleaseDate = this.movie?.release_date;
      const currentRating = this.ratingForMedia(this.result);

      if (!currentReleaseDate || !currentRating) {
        return null;
      }

      const currentDate = new Date(currentReleaseDate);

      // Get all movies released before this one
      const earlierMovies = this.allEntriesWithFlatKeywordsAdded
        .filter((result) => {
          const releaseDate = result.movie?.release_date;
          if (!releaseDate) return false;

          const movieDate = new Date(releaseDate);
          return movieDate < currentDate;
        })
        .filter((result) => {
          // Only include movies with a rating higher than current movie
          const rating = this.ratingForMedia(result);
          return rating > currentRating;
        })
        .sort((a, b) => {
          // Sort by release date descending (most recent first)
          const dateA = new Date(a.movie.release_date);
          const dateB = new Date(b.movie.release_date);
          return dateB - dateA;
        });

      // Return the most recent movie (first in the sorted array) that has a higher rating
      return earlierMovies.length > 0 ? earlierMovies[0] : null;
    },

    // The Best since tile's folded line: "E.T., 6 years".
    // The Fingerprint row's closed line; empty (no row) when the film has no
    // print, e.g. a Letterboxd import.
    fingerprintSummary () {
      return fingerprintBrief(entryFingerprint(this.previousEntry, this.$store));
    },
    bestSinceSummary () {
      if (!this.lastHigherRatedMovie) return '';
      return `${this.lastHigherRatedMovie.movie.title}, ${this.bestSinceSpan}`;
    },
    clubFetchKey () {
      const me = this.$store.getters.socialUserKey || '';
      const native = this.$store.getters.socialFriendKeys || [];
      const external = Object.keys(this.$store.state?.settings?.externalFriends || {});
      return [this.$route?.params?.tmdbId || '', me, ...native, ...external].join('|');
    },
    // Only to decide whether the panel shows; FriendsWhoSaw draws the lines.
    // Friends with a Letterboxd review of it count too (friendReviews.js).
    clubFriends () {
      return clubLinesFor(this.$store.getters.filmClubFriends, this.$store.state.friendLetterboxd, this.movie && this.movie.id);
    },
    bestSinceSpan () {
      if (!this.lastHigherRatedMovie) return '';
      return this.formatTimeDifference(this.lastHigherRatedMovie.movie.release_date, this.movie.release_date);
    },
  },
  methods: {
    // A tap anywhere on the score tile. A tap on the control itself is
    // already handled there (and bubbles up to here): don't step twice.
    // Asked of the event's PATH, not of where its target is now: the control
    // has just swapped the tapped number for the next view, so the target is
    // already out of the page and `contains` says no (it stepped two at a time).
    cycleScoreView (event) {
      const toggle = this.$refs.scoreToggle;
      if (!toggle) return;
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (toggle.$el && path.includes(toggle.$el)) return;
      toggle.cycleVisibleRatingType();
    },
    trackLetterboxdOpen () {
      trackEvent('letterboxd-open');
    },
    // "812th watch" — this viewing's place among every dated viewing you've
    // logged (watchNumbers.js). getAllRatings keeps the stored order, so the
    // row index is the rating's index.
    watchNumberLabel (index) {
      const dbKey = this.previousEntry?.dbKey;
      if (!dbKey) return null;
      const number = watchNumberOf(watchNumbersFor(this.$store.getters.allMediaAsArray), dbKey, index);
      return number ? `${ordinalSuffix(number)} watch` : null;
    },
    formatScore,
    criticRoleLabel,
    criticByline,
    onCriticsToggle (open) {
      if (open && (this.critics.state === 'idle' || this.critics.tmdbId !== this.movie?.id)) this.loadCritics();
      if (open && this.cinemaScore.tmdbId !== this.movie?.id) this.loadCinemaScore();
    },
    cinemaScoreReading,
    async loadArchiveBoxOffice (tmdbId) {
      if (!tmdbId) return;
      this.archive = { tmdbId, film: null };
      const film = await fetchArchiveFilm(tmdbId);
      // MovieDetail is reused film to film; a slow answer for the last film
      // must not land on this one.
      if (this.movie?.id !== tmdbId) return;
      this.archive = { ...this.archive, film };
    },
    formatMoneyShort,
    async loadCinemaScore () {
      const movie = this.movie;
      if (!movie?.id) return;
      const tmdbId = movie.id;
      this.cinemaScore = { tmdbId, score: null };
      const score = await fetchCinemaScore({
        tmdbId,
        title: movie.title,
        year: Number(String(movie.release_date || '').slice(0, 4)) || null
      });
      if (this.movie?.id !== tmdbId) return;
      this.cinemaScore = { tmdbId, score };
    },
    async loadCritics () {
      const movie = this.movie;
      if (!movie?.id) return;
      const tmdbId = movie.id;
      this.critics = { tmdbId, state: 'loading', reviews: [], message: '' };
      try {
        const { status, reviews } = await fetchCriticReviews({
          tmdbId,
          title: movie.title,
          year: Number(String(movie.release_date || '').slice(0, 4)) || null,
          director: this.getCrewMember('Director', 'strict')[0] || ''
        });
        // MovieDetail is reused film to film; a slow answer for the last film
        // must not land on this one.
        if (this.movie?.id !== tmdbId) return;
        this.critics = { tmdbId, state: status, reviews, message: '' };
      } catch (error) {
        if (this.movie?.id !== tmdbId) return;
        this.critics = { tmdbId, state: 'error', reviews: [], message: criticErrorMessage(error) };
      }
    },
    async loadMovieData (tmdbId) {
      this.castExpanded = false;
      this.relogStars = null;
      this.crewOverflow = {};
      try {
        // Wait for database to be loaded if it isn't already
        if (!this.$store.state.dbLoaded) {
          // Wait for database to load
          await new Promise((resolve) => {
            const unwatch = this.$watch(
              () => this.$store.state.dbLoaded,
              (newVal) => {
                if (newVal) {
                  unwatch();
                  resolve();
                }
              }
            );
          });
        }

        // Check if movie exists in user's database
        const allResults = this.$store.getters.allMediaAsArray || [];
        const existingMovie = allResults.find(r => r.movie?.id?.toString() === tmdbId);

        if (existingMovie) {
          this.movie = existingMovie.movie;
          this.result = existingMovie;
          this.previousEntry = existingMovie;
        } else {
          // Not in the library. In practice the only way here is a friend's
          // activity — a "Seth logged X" push lands on /movie/<id> whether or
          // not you've seen X (push-notify.js can't tell). Bug report
          // 2026-09-21: "When a friend logs a movie that isn't in my
          // library, tapping the notification should take me to my film
          // club." Home was the old fallback, which read as the tap doing
          // nothing at all.
          this.$router.push('/film-club');
          return;
        }

        this.critics = { tmdbId: null, state: 'idle', reviews: [], message: '' };

        // Load Letterboxd data if available
        this.loadLetterboxdExtras(tmdbId);
        // "On Letterboxd" reads the synced diary; a page opened straight
        // from a link may arrive before Home has loaded it. Once only — the
        // read includes the whole shared film cache.
        if (this.$store.state.settings.letterboxdConnected && !this.$store.state.letterboxdReviews) {
          this.$store.dispatch('ensureLetterboxdData');
        }
      } catch (error) {
        console.error('Error loading movie data:', error);
        this.$router.push('/');
      }
    },

    goBack () {
      // Show loading state immediately
      this.isLoading = true;

      const target = navigationTarget({
        backPath: this.$router?.options?.history?.state?.back,
        currentPath: this.$route?.fullPath,
        parentPath: this.$route?.meta?.parent || '/',
        titleFor: (path) => this.$router?.resolve?.(path)?.meta?.title,
        avoid: ['/login']
      });

      // Tapping through cast members walks you movie → movie → movie, and
      // stepping back out one page at a time is nobody's idea of "back" —
      // that chain is why this always pushed home. It still does, but ONLY
      // for that case: arriving here from the Film Club or the watchlist now
      // returns you there instead of dumping you on the home screen.
      const cameFromAnotherMovie = target.useBack && target.path.startsWith('/movie/');

      // If the pop leads nowhere (history.state.back can name a page the
      // browser can no longer return to), go home rather than spin forever.
      if (target.useBack && !cameFromAnotherMovie) {
        backOrFallback(this.$router, '/', { beforeFallback: () => this.prepareHomeHandoff() });
        return;
      }

      this.prepareHomeHandoff();
      this.$router.push('/');
    },

    // Home-specific handoffs: restore the scroll position it saved, and
    // feature this movie in its banner.
    prepareHomeHandoff () {
      this.$store.commit('setHomePageNavigationIntent', 'close');
      this.$store.commit('setBannerRequest', { type: 'movie', movieId: this.result && this.result.movie && this.result.movie.id });
    },

    clearBackSpinner () {
      if (document.visibilityState !== 'hidden') this.isLoading = false;
    },

    /**
     * Clicking a name, genre, keyword or studio on this page.
     *
     * These hand off as a TYPED chip, the way `searchForTag` always has.
     * They used to hand off as free text and lean on Home's
     * `detectFilterType` cascade to work out what they meant — which
     * happened to work, because a link's text is by definition an exact
     * entity name. That stopped being true on 2026-08-29, when typed text
     * became a plain search on purpose (Matt: "why do we need a name search
     * separate from a title search?"). A click is not typing: you tapped a
     * specific person on a specific film, so the type is known here and is
     * no longer worth re-deriving — and re-deriving it is exactly what would
     * drag in a film merely CALLED "Heist of the Lantern Thriller" when you
     * clicked the keyword "heist" (MovieDetailSearchLinks.test.js).
     */
    searchFor (query, type) {
      // Set navigation intent to scroll to top
      this.$store.commit('setHomePageNavigationIntent', 'search');

      // If the clicked value has a known type, promote its group to the top of
      // the grouped result hierarchy (e.g. clicking a keyword puts Keywords first).
      const groupKey = this.groupKeyForClickType(type);
      this.$store.commit('setHomePagePromoteGroup', groupKey);

      const chip = this.chipForClick(query, type);
      this.$store.commit('setHomePageSearchValue', chip ? '' : query);
      this.$store.commit('setHomePageSearchChips', chip ? [chip] : []);
      this.$store.commit('setHomePageScrollPosition', 0); // Scroll to top for new search
      // Feature a movie from the upcoming search results in the home banner.
      this.$store.commit('setBannerRequest', { type: 'fromResults' });
      this.$router.push('/');
    },
    /**
     * The chip a click means, or null to fall back to a plain search.
     *
     * Every crew role is a `person` chip: Home splits a person's results into
     * Director / Cast / Producer sections itself (personRoleGroups), so the
     * role is a display concern there, not a different question. `genreId`
     * rides along because a genre chip carries its identity from wherever it
     * was created (see Home's createFilterByType).
     */
    chipForClick (query, type) {
      const value = String(query || '').trim();
      if (!value) return null;

      const asPerson = ['director', 'cast', 'writer', 'composer', 'editor', 'photo', 'producer'];
      const stamp = (chipType, extra = {}) => ({
        id: `${chipType}-${Date.now()}`,
        type: chipType,
        value,
        display: value,
        ...extra
      });

      if (asPerson.includes(type)) return stamp('person');
      if (type === 'genre') return stamp('genre', { genreId: genreIdFor(value) });
      if (type === 'keyword') return stamp('keyword');
      if (type === 'company') return stamp('company');
      if (type === 'place') return stamp('place');
      if (type === 'setDuring') return stamp('setDuring', { display: `Set during: ${value}` });
      // 'title' and anything unlabelled stay a plain search — a title IS the
      // free-text question, and an unknown click should not invent a filter.
      return null;
    },
    groupKeyForClickType (type) {
      // Maps the type of value clicked on the detail page to a grouped-result
      // group key. Returns null for unknown/typeless clicks (e.g. year).
      const map = {
        keyword: 'keyword-genre',
        genre: 'keyword-genre',
        place: 'place',
        director: 'director',
        cast: 'cast',
        producer: 'producer',
        company: 'company',
        title: 'title',
        writer: 'writer',
        composer: 'music',
        editor: 'editor',
        photo: 'cinematographer'
      };
      return map[type] || null;
    },

    // Every film with a viewing in this medium: a `medium` chip, the
    // searchForTag way (a medium lives on the viewing, like a tag).
    searchForMedium (medium) {
      const value = String(medium || '').trim();
      if (!value) return;
      this.$store.commit('setHomePageNavigationIntent', 'search');
      this.$store.commit('setHomePageSearchValue', '');
      this.$store.commit('setHomePageSearchChips', [{
        id: `medium-${Date.now()}`,
        type: 'medium',
        value,
        display: `Watched: ${value}`
      }]);
      this.$store.commit('setHomePageScrollPosition', 0);
      this.$router.push('/');
    },

    searchForTag (tag) {
      // Set navigation intent to scroll to top
      this.$store.commit('setHomePageNavigationIntent', 'search');

      // Create a tag chip and navigate back to home
      const tagChip = {
        id: `tag-${Date.now()}`,
        type: 'tag',
        value: tag,
        display: `Tag: ${tag}`
      };
      this.$store.commit('setHomePageSearchValue', ''); // Clear search input
      this.$store.commit('setHomePageSearchChips', [tagChip]); // Set tag chip
      this.$store.commit('setHomePageScrollPosition', 0); // Scroll to top for new search
      this.$router.push('/');
    },

    rateMedia (movie) {
      this.$store.commit('setMovieToRate', movie);
      this.$router.push('/rate-movie');
    },

    // Amend an existing viewing instead of logging a new one. Order matters:
    // setMovieToRate CLEARS ratingToEdit (so a plain "Add New Rating" can
    // never inherit a stale target), so the target is set after it.
    editRating (index) {
      this.$store.commit('setMovieToRate', this.topStructure(this.result));
      this.$store.commit('setRatingToEdit', { dbKey: this.result.dbKey, index });
      this.$router.push('/rate-movie');
    },

    // Copy over all the helper methods from DBGridLayoutSearchResult
    getYear (media) {
      const date = media?.movie?.release_date;
      return date ? new Date(date).getFullYear() : 'Unknown';
    },

    prettifyRuntime (result) {
      const runtime = result?.movie?.runtime;
      if (!runtime) return 'Runtime unknown';

      const hours = Math.floor(runtime / 60);
      const minutes = runtime % 60;

      if (hours > 0) {
        return `${hours}h ${minutes}m`;
      } else {
        return `${minutes}m`;
      }
    },

    multipleEntries (array) {
      return Array.isArray(array) && array.length > 1;
    },

    formatCurrency (amount) {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(amount);
    },

    turnArrayIntoList (array, key) {
      if (!Array.isArray(array)) return [];
      return key ? array.map(item => item[key]) : array;
    },

    getCrewMember (job, strict = false) {
      if (!this.topStructure(this.result)?.crew) return [];
      const crew = this.topStructure(this.result).crew.filter(member => {
        if (strict === 'strict') {
          return member.job === job;
        }
        return member.job?.includes(job);
      });
      return crew.map(member => member.name);
    },

    ratingForMedia (result) {
      return this.mostRecentRating(result).calculatedTotal;
    },

    normalizedRatingForMedia (result) {
      return this.mostRecentRating(result).normalizedRating;
    },

    mostRecentRating (media) {
      return getRating(media);
    },

    formattedDate (date) {
      if (!date) return '';
      return new Date(date).toLocaleDateString();
    },
    /** "Jul 5, 2025" for a viewing line; "Undated" when the rating has none. */
    viewingDateLabel (date) {
      if (!date) return 'Undated';
      return new Date(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    },
    /** The eight criteria of a rating, named in full, in the order they were asked. */
    viewingCriteria (rating) {
      const stickiness = rating.stickiness && rating.stickiness !== 0 ? rating.stickiness : 1;
      return [
        { key: 'direction', label: 'Direction', value: rating.direction },
        { key: 'imagery', label: 'Imagery', value: rating.imagery },
        { key: 'story', label: 'Story', value: rating.story },
        { key: 'performance', label: 'Performance', value: rating.performance },
        { key: 'soundtrack', label: 'Soundtrack', value: rating.soundtrack },
        { key: 'stickiness', label: 'Stickiness', value: stickiness },
        { key: 'love', label: 'Love', value: rating.love },
        { key: 'overall', label: 'Overall', value: rating.overall }
      ];
    },

    // Same pattern as Insights.resumeAwards — jump straight into that year's
    // PersonalAwardsModal (bypassing the once-a-day gate) so tapping a personal
    // award on a movie's page doubles as a shortcut back into editing it.
    openWeb () {
      const id = this.topStructure(this.result)?.id;
      if (id) this.$router.push({ path: '/web', query: { movie: String(id) } });
    },
    // A friend's award opens their ceremony's board for that year on the
    // awards screen (Matt, 2026-10-07: see friends' awards on the movie page
    // and flip through their history).
    openFriendAwardsYear (group, year) {
      if (!group?.tabId) return;
      this.$router.push({ path: '/awards', query: { ceremony: group.tabId, year: Number(year) } });
    },
    openPersonalAwardsYear (year) {
      // Direct to the awards page — the old settings-flag handoff could
      // race the navigation and open nothing (see Insights.resumeAwards).
      this.$router.push({ path: '/awards', query: { year: Number(year) } });
    },

    parseNamesToList (names) {
      try {
        if (!names) return '';

        // If it's a string, return as-is
        if (typeof names === 'string') {
          return names;
        }

        // If it's an array
        if (Array.isArray(names)) {
          if (names.length === 0) return '';

          // Check if array contains objects with name property
          if (names[0] && typeof names[0] === 'object' && names[0].name) {
            return names.map((name) => name.name).join(', ');
          }

          // Array of strings
          return names.join(', ');
        }

        // Fallback for other types
        return String(names);
      } catch (error) {
        console.error('Failed to parse names:', error);
        return '';
      }
    },

    // Letterboxd integration methods
    isMovieLoggedOnLetterboxd () {
      // First check manual overrides
      const movie = this.topStructure(this.result);
      const overrides = this.$store.state.settings.letterboxdOverrides || {};

      // Create override key to match what we use in Settings
      const overrideKey = `${movie.title.toLowerCase().replace(/[^a-z0-9]/g, '')}_${this.getYear(this.result)}`;

      if (overrides[overrideKey]) {
        return true; // Manual override says this movie is logged
      }

      // The synced diary (store, 2026-09-29) is the only answer. The CORS
      // proxy scraper that used to back it up here failed on nearly every
      // open and tried three proxies each time (Sentry, 2026-10-09).
      return Boolean(this.$store.state.letterboxdReviews?.[movie.id]);
    },

    logOnLetterboxd () {
      const movie = this.topStructure(this.result);

      if (this.letterboxdTile === 'logged') {
        // Movie is logged - open the movie's Letterboxd page where user can see their diary entries
        const urls = LetterboxdUrlService.generateUrls(movie.title, this.getYear(this.result));

        if (urls && urls.webUrl) {
          // Open the movie's page on Letterboxd - use location.href to avoid white screen on return
          goTo(urls.webUrl);
        } else {
          // Fallback: open user's diary page
          const username = this.$store.state.settings.letterboxdUsername;
          if (username) {
            const diaryUrl = `https://letterboxd.com/${username}/films/diary/`;
            goTo(diaryUrl);
          }
        }
      } else {
        // Not logged, or a newer viewing than the diary has: open the log
        // screen with this viewing's date and stars.
        this.relogOnLetterboxd();
      }
    },

    // `from` says where the stars card shows: under the action tiles, or
    // inside the Letterboxd tile where its button was tapped.
    relogOnLetterboxd (from = 'tiles') {
      const movie = this.topStructure(this.result);
      const change = relogStarsChange({
        diaryNode: this.$store.state.letterboxdReviews?.[movie?.id],
        newStars: normalizedRatingToStars(this.normalizedRatingForMedia(this.result))
      });
      this.relogStars = change ? { ...change, from } : null;
      if (!this.relogStars) this.openLetterboxdLog();
    },

    openLetterboxdLog () {
      this.relogStars = null;
      const movie = this.topStructure(this.result);
      // Pre-fill the star rating from Cinema Roll's normalized score.
      const success = LetterboxdUrlService.logMovie(movie.title, this.getYear(this.result), {
        normalizedRating: this.normalizedRatingForMedia(this.result),
        // The date it was actually watched, not today. mostRecentRating is
        // the latest viewing, which is the one being logged when a movie has
        // been seen more than once.
        viewingDate: this.mostRecentRating(this.result)?.date
      });

      if (!success) {
        console.error('Failed to open movie on Letterboxd for logging:', movie.title);
        ErrorLogService.error('Failed to open movie on Letterboxd for logging:', movie.title);
      }
    },

    starsFor,
    watchedDateLabel,
    compactCount,
    // "A, B, C +12" — the first few names and how many more are folded away.
    /** Names with their library counts, the shape NameRow takes. */
    people (names) {
      return (names || []).filter(Boolean).map((name) => ({ name, count: this.countCastCrew(name) }));
    },
    listSummary (names, shown = 3) {
      const list = (names || []).filter(Boolean);
      if (!list.length) return '';
      const rest = list.length - shown;
      return list.slice(0, shown).join(', ') + (rest > 0 ? ` +${rest}` : '');
    },
    // My diary entries for this film and its public stats, each on its own
    // promise so a slow one never holds up the other. A stale request (the
    // user tapped through to another film) is dropped by the id check.
    loadLetterboxdExtras (tmdbId) {
      const id = Number(tmdbId);
      this.letterboxdReviews = [];
      this.letterboxdFilmStats = null;
      this.showLetterboxdReviews = false;
      if (!Number.isInteger(id) || id <= 0) return;
      const topKey = this.$store.getters.databaseTopKey;
      myLetterboxdReviews(topKey, id)
        .then((reviews) => {
          if (Number(this.$route.params.tmdbId) === id) this.letterboxdReviews = reviews;
          return reviews;
        })
        .catch(() => {});
      this.freshenLetterboxd();
      letterboxdFilm(id, { online: this.$store.state.isOnline !== false })
        .then((stats) => {
          if (Number(this.$route.params.tmdbId) === id) this.letterboxdFilmStats = stats;
          return stats;
        })
        .catch(() => {});
    },

    // My newest Letterboxd entries, fetched now rather than at the next
    // six-hourly sweep (freshenMyLetterboxd), so a review I just wrote is on
    // the page and in Talk it over. Only this film's few entries are re-read.
    freshenLetterboxd () {
      if (document.visibilityState === 'hidden') return;
      if (!this.$store.state.settings?.letterboxdConnected || this.$store.state.isOnline === false) return;
      const id = Number(this.$route.params.tmdbId);
      if (!Number.isInteger(id) || id <= 0) return;
      const topKey = this.$store.getters.databaseTopKey;
      freshenMyLetterboxd()
        .then((ids) => (ids.includes(id) && Number(this.$route.params.tmdbId) === id ? myLetterboxdReviews(topKey, id) : null))
        .then((reviews) => {
          if (reviews && Number(this.$route.params.tmdbId) === id) this.letterboxdReviews = reviews;
          return reviews;
        })
        .catch(() => {});
    },

    // A conversation with Claude about this film, opened in Claude itself
    // with what I already think of it (assets/javascript/claudeChat.js).
    talkItOver () {
      const film = this.topStructure(this.result) || this.movie;
      if (!film?.title) return;
      const rated = Boolean(this.result?.ratings?.length);
      const rating = rated ? this.mostRecentRating(this.result) : null;
      const prompt = buildPrompt({
        title: film.title,
        year: String(film.release_date || '').slice(0, 4),
        directors: this.directorNames.slice(0, 3),
        rating,
        rank: rated ? this.ordinalRank : '',
        watches: this.result?.ratings?.length || 0,
        lastWatched: rating?.date ? this.viewingDateLabel(rating.date) : '',
        reviews: this.letterboxdWrittenReviews
      });
      window.open(claudeChatUrl(prompt), '_blank');
    },

    goToWikipedia (query) {
      const searchTerm = query || this.topStructure(this.result)?.title;
      // Route through Wikipedia's "go to page, else search" endpoint rather
      // than a raw /wiki/<title> URL. Award ceremony titles are often
      // ordinal ("83rd Golden Globe Awards") and a guessed/approximate title
      // can miss — this still jumps straight to an exact match, but falls
      // back to a useful results list instead of a dead "page does not
      // exist" screen (see otherAwards.js's buildWikipediaQuery).
      const url = `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(searchTerm)}&go=Go`;
      window.open(url, '_blank');
    },

    topStructure (result) {
      if (!result?.movie) return null;
      return {
        ...result.movie,
        flatKeywords: this.computeFlatKeywords(result.movie)
      };
    },

    computeFlatKeywords,

    toggleKeywordEditor () {
      this.isEditingKeywords = !this.isEditingKeywords;
      if (!this.isEditingKeywords) {
        this.keywordInput = '';
      }
    },

    closeKeywordEditor () {
      this.isEditingKeywords = false;
      this.keywordInput = '';
    },

    async persistKeywordChange ({ customKeywords, removedKeywords }) {
      if (!this.result?.dbKey) return;
      const updated = {
        ...this.result,
        movie: {
          ...this.result.movie,
          customKeywords,
          removedKeywords
        }
      };

      try {
        // Leaf-path durable writes (StampGame's pattern) — the old
        // whole-entry setDBValue was lossy offline and could clobber
        // concurrent field changes (2026-08-15 offline audit).
        await this.$store.dispatch('writeDurably', {
          path: `movieLog/${this.result.dbKey}/movie/customKeywords`,
          value: customKeywords
        });
        await this.$store.dispatch('writeDurably', {
          path: `movieLog/${this.result.dbKey}/movie/removedKeywords`,
          value: removedKeywords
        });
        this.result = updated;
        if (this.previousEntry && this.previousEntry.dbKey === updated.dbKey) {
          this.previousEntry = updated;
        }
      } catch (error) {
        console.error('Error saving keyword change:', error);
        ErrorLogService.error('Error saving keyword change:', error);
      }
    },

    async removeKeyword (keyword) {
      if (!keyword || !this.result?.movie) return;
      const existingRemoved = this.result.movie.removedKeywords || [];
      const existingCustom = this.result.movie.customKeywords || [];

      const nextCustom = existingCustom.filter((k) => k !== keyword);
      const nextRemoved = existingRemoved.includes(keyword)
        ? existingRemoved
        : [...existingRemoved, keyword];

      await this.persistKeywordChange({
        customKeywords: nextCustom,
        removedKeywords: nextRemoved
      });
    },

    async addKeyword (keyword) {
      const trimmed = (keyword || '').trim();
      if (!trimmed || !this.result?.movie) return;

      const existingRemoved = this.result.movie.removedKeywords || [];
      const existingCustom = this.result.movie.customKeywords || [];

      const nextRemoved = existingRemoved.filter(
        (k) => k.toLowerCase() !== trimmed.toLowerCase()
      );

      const alreadyVisible = this.currentKeywordsLowercase.has(trimmed.toLowerCase());
      let nextCustom = existingCustom;
      if (!alreadyVisible && !existingCustom.some((k) => k.toLowerCase() === trimmed.toLowerCase())) {
        nextCustom = [...existingCustom, trimmed];
      }

      this.keywordInput = '';

      await this.persistKeywordChange({
        customKeywords: nextCustom,
        removedKeywords: nextRemoved
      });
    },

    addTypedKeyword () {
      const typed = this.trimmedKeywordInput;
      if (!typed) return;
      // Match any existing keyword case-insensitively so we don't create dupes
      const match = Object.keys(this.keywordCounts).find(
        (name) => name.toLowerCase() === typed.toLowerCase()
      );
      this.addKeyword(match || typed);
    },

    // --- Tag editor ---
    toggleTagEditor () {
      this.isEditingTags = !this.isEditingTags;
      if (this.isEditingTags) {
        // Auto-expand the most recent viewing
        const first = this.orderedRatingsForEditor[0];
        if (first) {
          this.expandedViewingKeys = { [first._editorKey]: true };
        }
      } else {
        this.tagInputs = {};
        this.expandedViewingKeys = {};
      }
    },

    closeTagEditor () {
      this.isEditingTags = false;
      this.tagInputs = {};
      this.expandedViewingKeys = {};
    },

    toggleViewingExpansion (editorKey) {
      this.expandedViewingKeys = {
        ...this.expandedViewingKeys,
        [editorKey]: !this.expandedViewingKeys[editorKey]
      };
    },

    tagsForRating (rating) {
      if (!rating || !Array.isArray(rating.tags)) return [];
      return rating.tags.map((t) => t && t.title).filter(Boolean);
    },

    trimmedTagInputFor (editorKey) {
      return ((this.tagInputs && this.tagInputs[editorKey]) || '').trim();
    },

    tagSuggestionsFor (editorKey) {
      const rating = this.orderedRatingsForEditor.find((r) => r._editorKey === editorKey);
      if (!rating) return [];
      return buildTagSuggestions({
        query: this.trimmedTagInputFor(editorKey),
        alreadyOnViewing: this.tagsForRating(rating),
        globalTagCounts: this.tagCounts,
        vocabularyTitles: this.viewingTagVocabularyTitles
      });
    },

    canCreateTypedTagFor (editorKey) {
      const rating = this.orderedRatingsForEditor.find((r) => r._editorKey === editorKey);
      if (!rating) return false;
      return canCreateNewTag({
        query: this.trimmedTagInputFor(editorKey),
        alreadyOnViewing: this.tagsForRating(rating),
        globalTagCounts: this.tagCounts,
        vocabularyTitles: this.viewingTagVocabularyTitles
      });
    },

    async persistRatingsChange (nextRatings) {
      if (!this.result || !this.result.dbKey) return;
      const updated = {
        ...this.result,
        ratings: nextRatings
      };
      try {
        // Leaf-path durable write — survives offline, can't clobber other
        // entry fields (2026-08-15 offline audit).
        await this.$store.dispatch('writeDurably', {
          path: `movieLog/${this.result.dbKey}/ratings`,
          value: nextRatings
        });
        this.result = updated;
        if (this.previousEntry && this.previousEntry.dbKey === updated.dbKey) {
          this.previousEntry = updated;
        }
      } catch (error) {
        console.error('Error saving tag change:', error);
        ErrorLogService.error('Error saving tag change:', error);
      }
    },

    async addVocabularyTagIfNew (title) {
      const trimmed = (title || '').trim();
      if (!trimmed) return;
      const exists = this.viewingTagVocabularyTitles.some(
        (n) => n.toLowerCase() === trimmed.toLowerCase()
      );
      if (exists) return;

      const newDbKey = `${new Date().getTime()}-${crypto.randomUUID()}`;
      try {
        await this.$store.dispatch('writeDurably', {
          path: `settings/tags/viewing-tags/${newDbKey}`,
          value: { title: trimmed }
        });
      } catch (error) {
        console.error('Error adding tag to vocabulary:', error);
        ErrorLogService.error('Error adding tag to vocabulary:', error);
      }
    },

    findRatingIndexByEditorKey (editorKey) {
      const found = this.orderedRatingsForEditor.find((r) => r._editorKey === editorKey);
      return found ? found._originalIndex : -1;
    },

    async addTagToViewing (editorKey, tagTitle) {
      const trimmed = (tagTitle || '').trim();
      if (!trimmed) return;
      const idx = this.findRatingIndexByEditorKey(editorKey);
      if (idx < 0 || !this.result || !Array.isArray(this.result.ratings)) return;

      const existing = this.result.ratings[idx].tags || [];
      const already = existing.some((t) => t && t.title && t.title.toLowerCase() === trimmed.toLowerCase());
      if (already) {
        this.tagInputs = { ...this.tagInputs, [editorKey]: '' };
        return;
      }

      const nextRatings = this.result.ratings.map((rating, i) => {
        if (i !== idx) return rating;
        return { ...rating, tags: [...existing, { title: trimmed }] };
      });

      this.tagInputs = { ...this.tagInputs, [editorKey]: '' };

      await this.addVocabularyTagIfNew(trimmed);
      await this.persistRatingsChange(nextRatings);
    },

    addTypedTag (editorKey) {
      const typed = this.trimmedTagInputFor(editorKey);
      if (!typed) return;
      const matchInCounts = Object.keys(this.tagCounts).find(
        (name) => name.toLowerCase() === typed.toLowerCase()
      );
      const matchInVocab = this.viewingTagVocabularyTitles.find(
        (name) => name.toLowerCase() === typed.toLowerCase()
      );
      this.addTagToViewing(editorKey, matchInCounts || matchInVocab || typed);
    },

    async removeTagFromViewing (editorKey, tagTitle) {
      if (!tagTitle) return;
      const idx = this.findRatingIndexByEditorKey(editorKey);
      if (idx < 0 || !this.result || !Array.isArray(this.result.ratings)) return;

      const existing = this.result.ratings[idx].tags || [];
      const nextTags = existing.filter(
        (t) => !(t && t.title && t.title.toLowerCase() === tagTitle.toLowerCase())
      );
      if (nextTags.length === existing.length) return;

      const nextRatings = this.result.ratings.map((rating, i) => {
        if (i !== idx) return rating;
        return { ...rating, tags: nextTags };
      });

      await this.persistRatingsChange(nextRatings);
    },

    getBackdropPath () {
      // Check if user has selected a custom backdrop
      return this.result?.customBackdropPath || this.movie?.backdrop_path;
    },

    // Rating deletion methods
    showConfimDeleteButton (dbKey, index) {
      const deleteButton = document.getElementById(`delete-button-${dbKey}-${index}`);
      const confirmDeleteButton = document.getElementById(`confirm-delete-button-${dbKey}-${index}`);

      deleteButton.classList.add('d-none');
      confirmDeleteButton.classList.remove('d-none');
    },

    showDeleteButton (dbKey, index) {
      const deleteButton = document.getElementById(`delete-button-${dbKey}-${index}`);
      const confirmDeleteButton = document.getElementById(`confirm-delete-button-${dbKey}-${index}`);

      deleteButton.classList.remove('d-none');
      confirmDeleteButton.classList.add('d-none');
    },

    deleteRating (entry, index) {
      let scratch = { ...entry };
      scratch.ratings.splice(index, 1);

      if (!scratch.ratings.length) {
        scratch = null;
      }

      // Durable: the old setDBValue deletion was lost offline, silently
      // RESURRECTING the deleted rating on reconnect (2026-08-15 audit).
      // Partial removals write the ratings leaf; removing the last rating
      // deletes the entry (writeDurably tombstones it for delta sync).
      const dbEntry = scratch === null
        ? { path: `movieLog/${entry.dbKey}`, value: null }
        : { path: `movieLog/${entry.dbKey}/ratings`, value: scratch.ratings };

      this.$store.dispatch('writeDurably', dbEntry);
      this.$store.commit('flashSaved', scratch === null ? 'Movie removed' : 'Viewing removed');
      document.querySelectorAll('.confirm-delete-button').forEach((button) => button.classList.add('d-none'));
      document.querySelectorAll('.delete-button').forEach((button) => button.classList.remove('d-none'));

      // Update local data to reflect the deletion
      if (scratch === null) {
        // Movie was completely removed, navigate back to home
        this.$router.push('/');
      } else {
        // Update local previousEntry data
        this.previousEntry = scratch;
      }
    },

    // Count methods using computed properties
    countDirector (name) {
      return this.countsDirectors[name] || 0;
    },

    countCastCrew (name) {
      return this.countsCastCrew[name] || 0;
    },

    countGenre (genre) {
      return this.countsGenres[genre] || 0;
    },

    countStudios (studio) {
      return this.countsStudios[studio] || 0;
    },

    formatTimeDifference (earlierDate, laterDate) {
      const earlier = new Date(earlierDate);
      const later = new Date(laterDate);
      const diffMs = later - earlier;
      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

      // Less than 7 days: show in days
      if (diffDays < 7) {
        return diffDays === 1 ? '1 day' : `${diffDays} days`;
      }

      // Less than 60 days: show in weeks
      if (diffDays < 60) {
        const weeks = Math.round(diffDays / 7);
        return weeks === 1 ? '1 week' : `${weeks} weeks`;
      }

      // Less than 730 days (2 years): show in months
      if (diffDays < 730) {
        const months = Math.round(diffDays / 30);
        return months === 1 ? '1 month' : `${months} months`;
      }

      // Otherwise: show in years
      const years = Math.round(diffDays / 365);
      return years === 1 ? '1 year' : `${years} years`;
    },

    onPosterTouch (phase, event) {
      if (!this.duoPosterPath) return;
      // The back link is on the poster; its touches are its own.
      if (phase === 'start' && event.target?.closest?.('.home-link')) { this.posterScroll?.stop(); this.posterTouchIsLink = true; return; }
      if (this.posterTouchIsLink) { if (phase === 'end') this.posterTouchIsLink = false; return; }
      if (!this.posterScroll) {
        this.posterScroll = createPosterScroll(() => this.$el?.querySelector?.('.movie-content'));
      }
      this.posterScroll[phase](event);
    },

    // On an open iPhone Duo the right-hand page scrolls by itself (duo.scss),
    // so the window has nowhere to go; everywhere else, as it always was.
    scrollArtworkIntoView (section) {
      if (duoBook()) {
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const rect = section.getBoundingClientRect();
      const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
      window.scrollTo({ top: rect.top + scrollTop - 100, behavior: 'smooth' });
    },

    getPosterPath (result) {
      return result?.customPosterPath || result?.movie?.poster_path;
    },

    navigateToMovie (tmdbId) {
      // Navigate to the new movie detail page
      this.$router.push(`/movie/${tmdbId}`);
    },

    // Poster selection methods
    async togglePosterOptions () {
      this.showPosterOptions = !this.showPosterOptions;

      // If showing posters, hide backdrops
      if (this.showPosterOptions) {
        this.showBackdropOptions = false;

        if (this.posterOptions.length === 0) {
          await this.loadPosterOptions();
        }

        // Scroll to bring the poster options into view
        this.$nextTick(() => {
          const posterSection = document.querySelector('.poster-options-grid');
          if (posterSection) {
            this.scrollArtworkIntoView(posterSection);
          }
        });
      }
    },

    async loadPosterOptions () {
      this.loadingPosters = true;

      try {
        const tmdbId = this.movie?.id;
        const apiKey = process.env.VUE_APP_TMDB_API_KEY;
        const imagesUrl = `https://api.themoviedb.org/3/movie/${tmdbId}/images?api_key=${apiKey}`;

        const response = await axios.get(imagesUrl);

        // Every poster TMDB has, the reader's language and text-free ones
        // first (it used to be the top six only, so the original "Raiders"
        // poster could never be picked; report 2026-11-28).
        const language = userLanguageFrom(navigator.language || navigator.userLanguage);
        this.posterOptions = orderPosterOptions(response.data.posters, language);
        this.postersShown = POSTER_FIRST_PAGE;
      } catch (error) {
        console.error('Error fetching poster options:', error);
        ErrorLogService.error('Error fetching poster options:', error);
      } finally {
        this.loadingPosters = false;
      }
    },

    getUserLanguage () {
      // Get user's language from browser
      const browserLang = navigator.language || navigator.userLanguage;
      // Extract country code (e.g., "en-US" -> "US", "en-GB" -> "GB")
      const countryCode = browserLang.includes('-') ? browserLang.split('-')[1].toUpperCase() : 'US';
      return countryCode;
    },

    showMorePosters () {
      this.postersShown += POSTER_PAGE_STEP;
    },

    // Re-observed after every page of posters: a fresh observe reports at
    // once, so a marker still near the screen keeps bringing more in.
    watchPosterSentinel () {
      this.stopPosterSentinel();
      const sentinel = this.$refs.posterSentinel;
      if (!this.showPosterOptions || !sentinel) return;
      if (typeof IntersectionObserver === 'undefined') {
        this.postersShown = this.posterOptions.length;
        return;
      }
      this.posterObserver = new IntersectionObserver((entries) => {
        if (entries.some(entry => entry.isIntersecting)) {
          this.stopPosterSentinel();
          this.showMorePosters();
        }
      }, { rootMargin: '0px 0px 800px 0px' });
      this.posterObserver.observe(sentinel);
    },

    stopPosterSentinel () {
      if (this.posterObserver) {
        this.posterObserver.disconnect();
        this.posterObserver = null;
      }
    },

    isSelectedPoster (posterPath) {
      const customPoster = this.result?.customPosterPath;
      return customPoster === posterPath || (!customPoster && posterPath === this.movie?.poster_path);
    },

    async selectPoster (posterPath) {
      try {
        // Local first, so the new poster is on screen the instant it is
        // tapped; the durable write follows. (It used to wait for the write
        // and then change, with nothing to say the tap had registered.)
        this.result.customPosterPath = posterPath;
        if (this.previousEntry) {
          this.previousEntry.customPosterPath = posterPath;
        }
        this.$store.commit('flashSaved', 'Poster saved');

        // Leaf-path durable write for the custom poster choice
        // (2026-08-15 offline audit).
        await this.$store.dispatch('writeDurably', {
          path: `movieLog/${this.result.dbKey}/customPosterPath`,
          value: posterPath
        });

        // Fire-and-forget: get the newly-chosen poster into the offline
        // image cache immediately rather than waiting for it to be viewed.
        warmImageCache([posterUrl(posterPath)]);
      } catch (error) {
        console.error('Error saving custom poster:', error);
        ErrorLogService.error('Error saving custom poster:', error);
      }
    },

    // Backdrop selection methods
    async toggleBackdropOptions () {
      this.showBackdropOptions = !this.showBackdropOptions;

      // If showing backdrops, hide posters
      if (this.showBackdropOptions) {
        this.showPosterOptions = false;

        if (this.backdropOptions.length === 0) {
          await this.loadBackdropOptions();
        }

        // Scroll to bring the backdrop options into view
        this.$nextTick(() => {
          const backdropSection = document.querySelector('.backdrop-options-grid');
          if (backdropSection) {
            this.scrollArtworkIntoView(backdropSection);
          }
        });
      }
    },

    async loadBackdropOptions () {
      this.loadingBackdrops = true;

      try {
        const tmdbId = this.movie?.id;
        const apiKey = process.env.VUE_APP_TMDB_API_KEY;
        const imagesUrl = `https://api.themoviedb.org/3/movie/${tmdbId}/images?api_key=${apiKey}`;

        const response = await axios.get(imagesUrl);
        const backdrops = response.data.backdrops || [];

        // Detect user's language preference
        const userLanguage = this.getUserLanguage();

        // Filter backdrops by language - prioritize user's language, then null (no text), then others
        const languageFilteredBackdrops = backdrops.filter(backdrop =>
          backdrop.iso_3166_1 === userLanguage || backdrop.iso_3166_1 === null || backdrop.iso_3166_1 === 'null'
        );

        // Use filtered list if we have enough, otherwise fall back to all backdrops
        const backdropsToSort = languageFilteredBackdrops.length >= 6 ? languageFilteredBackdrops : backdrops;

        // Sort by vote_count (descending) and take top 6
        this.backdropOptions = backdropsToSort
          .sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0))
          .slice(0, 6);
      } catch (error) {
        console.error('Error fetching backdrop options:', error);
        ErrorLogService.error('Error fetching backdrop options:', error);
      } finally {
        this.loadingBackdrops = false;
      }
    },

    isSelectedBackdrop (backdropPath) {
      const customBackdrop = this.result?.customBackdropPath;
      return customBackdrop === backdropPath || (!customBackdrop && backdropPath === this.movie?.backdrop_path);
    },

    async selectBackdrop (backdropPath) {
      try {
        // Local first (see selectPoster), then the durable write.
        this.result.customBackdropPath = backdropPath;
        if (this.previousEntry) {
          this.previousEntry.customBackdropPath = backdropPath;
        }
        this.$store.commit('flashSaved', 'Backdrop saved');

        // Update the movie entry in the database with the custom backdrop path
        // Leaf-path durable write for the custom backdrop choice
        // (2026-08-15 offline audit).
        await this.$store.dispatch('writeDurably', {
          path: `movieLog/${this.result.dbKey}/customBackdropPath`,
          value: backdropPath
        });

        // Update the movie data to immediately reflect the change
        if (this.movie) {
          this.movie.backdrop_path = backdropPath;
        }

        // Fire-and-forget: get the newly-chosen backdrop into the offline
        // image cache immediately rather than waiting for it to be viewed.
        warmImageCache([backdropUrl(backdropPath)]);
      } catch (error) {
        console.error('Error saving custom backdrop:', error);
        ErrorLogService.error('Error saving custom backdrop:', error);
      }
    }
  }
};
</script>

<style lang="scss" scoped>
@import '@/assets/scss/detail-scale';
.imported-note {
  align-items: center;
  background: #1b1b1b;
  border: 1px solid #333;
  border-radius: 8px;
  display: flex;
  gap: 0.75rem;
  margin-bottom: 0.6rem;
  padding: 0.55rem 0.75rem;

  p {
    color: #ddd;
    flex: 1;
    font-size: ds(0.8rem);
    margin: 0;
  }
}
.imported-rate {
  background: #1d4d63;
  border: 1px solid #3a8db3;
  border-radius: 8px;
  color: #fff;
  flex-shrink: 0;
  font-size: ds(0.8rem);
  min-height: 40px;
  padding: 0.35rem 0.75rem;

  &:active {
    background: #26647f;
  }
}
.movie-detail-page {
  @include detail-scale-root;
  background: #000;
  color: #fff;
}

.movie-header {
  position: relative;
  height: 200px;
  overflow: hidden;

  .backdrop-image {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  // Unified "Home" back affordance, matching Insights/RateMovie (caret + label,
  // top-left). Text-shadow keeps it legible over bright backdrops.
  .home-link {
    align-items: center;
    color: white;
    column-gap: 4px;
    cursor: pointer;
    display: flex;
    left: 12px;
    position: absolute;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
    top: calc(12px + var(--safe-top, 0px));
    z-index: 10;

    &.loading {
      pointer-events: none;
    }

    .spinner-border-sm {
      width: 20px;
      height: 20px;
    }
  }

  .header-overlay {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;

    h1 {
      position: absolute;
      font-size: ds(2rem);
      margin: 0;
      bottom: 0;
      color: white;
      background-color: rgba(0, 0, 0, 0.5);
      padding: 6px 12px;
      right: 0;
    }
  }
}

.movie-content {
  margin: 0 auto;
  max-width: 650px;
  padding: 1rem 1rem 120px; /* room for the Artwork row to clear the bug button */

  /* ---------------------------------------------------------------------
     Section accents (2026-08-17). The page was entirely flat black with grey
     labels and a Bootstrap-underlined link for every name, which made the
     underline the loudest thing on it. Every rule below is deliberately
     height-neutral: no new surfaces, no new padding, nothing removed. Matt:
     "I want all the information that's on there... I wouldn't want to get
     too much bulk here."

     The colours are NOT chosen for this page. The first attempt invented a
     hue per family and Matt read it exactly right — "the colors feel a
     little bit arbitrary" — not least because it used blue for people while
     blue already means Ratings elsewhere in the app. These are the app's own
     accents, carrying the meanings they already carry:

       purple  #cd7fe8  people   — Insights' People tab, where Favorite
                                   Directors/Actors/Composers/etc. live
       blue    #1D8BF1  ratings  — Insights' Ratings tab
       gold    #ffc107  awards   — wins throughout: Trophy Case, the Deep
                                   Stats crown, personal awards
       green   #6fd39b  labels   — genres, keywords and tags: the vocabulary
                                   you search your own library by. The one
                                   house choice here, kept in the family of
                                   Insights' Activity green.

     Production facts — box office, country, companies — get NO accent on
     purpose. They're TMDB's facts about the film rather than anything in
     your library's vocabulary, and the absence of colour is the signal. The
     links among them keep their default underline, so they still read as
     tappable.
     --------------------------------------------------------------------- */
  .directors, .cast, .writers, .composers, .songs,
  .editors, .cinematographers, .producers { --sec: #cd7fe8; }

  .genres, .keywords, .tags { --sec: #6fd39b; }

  .awards { --sec: #ffc107; }

  /* Every award name in gold was a wall of it — "we need to figure out how to
     break up the wall of yellow" (Insights, 2026-08-16). Gold now means won;
     nominated is a muted amber (#b9a06a, ~8:1 on this background). */
  .awards .nominees a.link { color: #b9a06a; }

  a {
    color: white;
    cursor: pointer;
  }

  h4 {
    font-size: ds(0.75rem);
    margin-bottom: 2px;
    color: #fff;
  }

  /* Micro-label, matching .standout-facet on Deep Stats and .coverage-month
     on Insights. Smaller than what it replaces, so it costs no height. */
  .directors, .cast, .writers, .composers, .songs, .editors, .cinematographers,
  .producers, .genres, .keywords, .tags, .awards {
    > h4,
    > .tags-header > h4,
    > .keywords-header > h4 {
      color: var(--sec);
      font-size: ds(0.65rem);
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }

    /* The underline was Bootstrap Reboot's, not a decision. Colour carries
       the "this is tappable" signal instead, and it reads far quieter across
       a list of fourteen editors. */
    a.link {
      color: var(--sec);
      text-decoration: none;
    }

    /* Mobile-first: press feedback is :active only — a tapped link on iOS
       keeps a :hover state forever, with no mouse to leave it. */
    a.link:active {
      opacity: 0.6;
    }

    .small-count-bubble {
      color: #9a9a9a;
    }
  }

  p {
    font-size: ds(1rem);
    margin-bottom: 1rem;
  }

  .pending-reconciliation-notice {
    background-color: #332701;
    border: 1px solid #ffc107;
    color: #ffe69c;
    border-radius: 4px;
    padding: 0.5rem 0.75rem;
    margin-bottom: 1rem;
    font-size: ds(0.9rem);

    a {
      color: #ffc107;
      font-weight: 600;
      margin-left: 0.5rem;
      text-decoration: underline;
    }
  }

  .rating-runtime-and-date {
    margin-bottom: 1rem;

    .rating-with-rank {
      align-items: baseline;
      display: flex;
      gap: 0.3rem;
    }


    .line-one {
      display: flex;
      justify-content: space-between;

      h3 {
        margin: 0;
      }
    }
  }

  .details-actions {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
    margin: 0 0 18px;

    .action-tile {
      align-items: center;
      background: rgba(255, 255, 255, 0.06);
      border: 0;
      border-radius: 6px;
      color: #fff;
      display: flex;
      flex-direction: column;
      gap: 4px;
      justify-content: center;
      min-height: ds(56px);
      padding: ds(8px) 6px;
      font-size: ds(0.7rem);
      letter-spacing: 0.04em;
      text-transform: uppercase;

      i { font-size: ds(1.15rem); line-height: 1; }
      &:active { background: rgba(255, 255, 255, 0.12); }
    }

    .action-primary,
    .action-primary i { color: #6fd39b; }

    .action-letterboxd.logged { color: #6fd39b; }
    .action-letterboxd.log-again { color: #ff8000; } /* Letterboxd's orange: something to do */

    .action-letterboxd-icon {
      height: ds(1.15rem);
      width: auto;
    }

    // Four tiles with Letterboxd, three without (Talk it over joined 2026-12-13).
    grid-template-columns: repeat(4, 1fr);
    &.two-up { grid-template-columns: repeat(3, 1fr); }
  }

  .letterboxd-stars-card {
    background: #2e2e2e;
    border-radius: 6px;
    color: #fff;
    font-size: ds(0.85rem);
    margin: -8px 0 18px;
    padding: 10px 12px;

    p { margin: 0 0 8px; }
    strong { color: #ff8000; }

    .letterboxd-stars-actions {
      display: flex;
      gap: 8px;
    }

    button {
      border: 0;
      border-radius: 6px;
      flex: 1;
      font-size: ds(0.75rem);
      letter-spacing: 0.04em;
      min-height: 40px;
      text-transform: uppercase;
    }

    .letterboxd-stars-open {
      background: #ff8000;
      color: #000;
      &:active { background: #cc6600; }
    }

    .letterboxd-stars-cancel {
      background: rgba(255, 255, 255, 0.08);
      color: #ccc;
      &:active { background: rgba(255, 255, 255, 0.16); }
    }
  }

  .awards {
    .awards-body {
      max-height: 150px;
      overflow-y: auto;
      padding: 6px;
      box-shadow: inset 0 0 5px -2px rgb(0 0 0 / 50%);
    }

    .award-group {
      margin-bottom: 0.75rem;

      .friend-awards-who { color: #ccc; font-weight: 400; text-transform: none; letter-spacing: 0; margin-left: 4px; }
      .friend-award { color: #fff; display: block; font-size: ds(0.8rem); padding: 1px 0; }
      .friend-award-year { color: #ccc; font-size: ds(0.7rem); margin-left: 2px; }
      .friend-award-name { margin-left: 4px; }

      h5 {
        color: #adb5bd;
        font-size: ds(0.85rem);
        text-transform: uppercase;
        letter-spacing: 0.03em;
        margin-bottom: 0.25rem;
      }

      h6 {
        color: #6c757d;
        font-size: ds(0.75rem);
        margin-bottom: 0;
        padding-left: 6px;
      }
    }

    .winners,
    .nominees {
      margin-bottom: 1rem;
      display: flex;
      flex-wrap: wrap;
      padding: 6px;
    }
  }

  /* Who made it, first. The director in the facts' own size; the cast as
     one line of whole names (NameRow) with "+N more". */
  .credits-band {
    background: rgba(255, 255, 255, 0.06);
    border-radius: 6px;
    margin: 0 0 18px; /* the actions grid leaves 18px above: a band's gap, not a tile's (Matt, 2026-10-06) */
    padding: ds(8px) ds(10px) ds(10px);
  }

  .credit-line {
    margin: 0;
    min-width: 0;

    + .credit-line { margin-top: 6px; }
  }

  .credit-label {
    color: #cd7fe8; /* the people tone */
    font-size: ds(0.62rem);
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .credit-directors {
    align-items: baseline;
    display: flex;
    flex-wrap: wrap;
    gap: 0 10px;

    .credit-name {
      color: #fff;
      font-size: ds(1.05rem);
      font-weight: 600;
      line-height: 1.3;
      text-decoration: none;
      white-space: nowrap;

      &:active { color: #ccc; }
    }
  }

  .credit-cast {
    font-size: ds(0.9rem);

    .credit-cast-head {
      align-items: center;
      display: flex;
      justify-content: space-between;
      margin-bottom: 2px;
    }
    .credit-cast-actions {
      display: inline-flex;
      gap: 6px;
    }
  }

  .web-button, .follow-button {
    align-items: center;
    background: rgba(255, 255, 255, 0.08);
    border: 0;
    border-radius: 999px;
    color: #fff;
    display: inline-flex;
    font-size: ds(0.65rem);
    gap: 4px;
    letter-spacing: 0.04em;
    line-height: 1;
    padding: 4px 9px;
    text-transform: uppercase;

    i { color: #cd7fe8; font-size: ds(0.85rem); }
    &:active { background: rgba(255, 255, 255, 0.16); }
    &.follow-button i { color: #e0b100; }
  }

  .credit-fewer {
    background: none;
    border: 0;
    color: #ccc;
    font-size: ds(0.65rem);
    margin-top: 2px;
    padding: 0;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .fact-strip {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
    margin: 0 0 8px;

    .fact {
      align-items: center;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      padding: ds(10px) 6px ds(8px);
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.06);
      color: #fff;
      text-align: center;
      text-decoration: none;
      min-height: ds(64px);

      &:active { background: rgba(255, 255, 255, 0.12); }
    }

    .fact-value {
      font-size: ds(1.35rem);
      font-weight: 700;
      line-height: 1.1;
    }

    .fact-label {
      color: #ccc;
      font-size: ds(0.62rem);
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }

    /* The score tile hosts the three-way toggle; its number has to sit
       exactly where the other tiles' values sit. */
    .fact-score {
      cursor: pointer;
      overflow: hidden;
      position: relative;

      /* The meter fills the tile behind the number, dimmed, and a soft dark
         pool under the number keeps it the brightest thing in the tile. */
      :deep(.score-fingerprint) {
        height: calc(100% - 10px);
        left: 5px;
        opacity: 0.7;
        pointer-events: none;
        position: absolute;
        top: 5px;
        width: calc(100% - 10px);
      }

      .rating-with-rank {
        display: block;
        position: relative; /* above the meter */
        text-shadow: 0 0 3px #000, 0 0 6px #000, 0 0 12px #000;
      }
      /* The cycle's last step: the number steps aside and the glyph is the
         whole tile, at full strength. */
      &.fact-score--glyph :deep(.score-fingerprint) { opacity: 1; }
      &.fact-score--glyph .rating-with-rank::before { display: none; }
      :deep(.score-fingerprint) { transition: opacity 0.15s ease; }
      @media (prefers-reduced-motion: reduce) {
        :deep(.score-fingerprint) { transition: none; }
      }

      .rating-with-rank::before {
        background: radial-gradient(ellipse at center, rgba(0, 0, 0, 0.62) 0%, rgba(0, 0, 0, 0.38) 45%, rgba(0, 0, 0, 0) 70%);
        content: "";
        inset: -6px -12px;
        position: absolute;
        z-index: -1;
      }
      :deep(.toggleable-rating) {
        height: auto;
        min-width: 0;
        justify-content: center;
        font-size: ds(1.35rem);
        line-height: 1.1;
      }
      :deep(.toggleable-rating h3) { font-size: ds(1.35rem); font-weight: 700; line-height: 1.1; }
      /* The parenthetical sits on the second line, in the other tiles'
         label size and colour; "your score" is gone. Not uppercased or
         letter-spaced like "RELEASED": "(normalized rating)" has to fit a
         third of a 402px phone, and "(1203RD)" reads badly. */
      :deep(.toggleable-rating label),
      :deep(.toggleable-rating .sub-line-spacer) {
        font-size: ds(0.62rem);
        color: #ccc;
      }
      /* Five stars at the number's size overflow a third of a phone
         (report, 2026-10-06), so they run at 80% on one line. The
         line-height makes up the difference (0.8 × 1.375 = 1.1) so the
         row stays the number's height and nothing jumps while tapping. */
      :deep(.toggleable-rating .has-stars),
      :deep(.toggleable-rating .no-stars) {
        font-size: 0.8em;
        line-height: 1.375;
        white-space: nowrap;
      }
    }
  }

  /* The You band's panel: viewings and Best since as thin lines in one
     rounded surface, the film tiles' look (report, 2026-10-04). */
  .you-panel {
    background: rgba(255, 255, 255, 0.05);
    border-radius: 8px;
    margin-bottom: 6px;
    overflow: hidden;

    .accordion-item + .accordion-item {
      border-top: 1px solid rgba(255, 255, 255, 0.08);
    }

  }

  /* The club's own surface, under yours. */
  .club-panel {
    background: rgba(255, 255, 255, 0.05);
    border-radius: 8px;
    margin-bottom: 6px;
    overflow: hidden;

    :deep(.friends-who-saw--compact) { border-top: 0; }
  }

  /* Inside the Best since tile: the sentence beside a poster you can tap. */
  .best-since-row {
    align-items: center;
    background: none;
    border: 0;
    border-radius: 6px;
    color: #fff;
    display: flex;
    gap: 10px;
    padding: 2px 0;
    text-align: left;
    width: 100%;

    &:active { background: rgba(255, 255, 255, 0.05); }
  }

  .best-since-thumb {
    border-radius: 3px;
    flex: 0 0 auto;
    height: 60px;
    object-fit: cover;
    width: 40px;
  }

  .best-since-text {
    color: #ccc;
    flex: 1 1 auto;
    font-size: ds(0.75rem);
    line-height: 1.3;

    strong { color: #fff; }
  }

  .best-since-chevron { color: #9a9a9a; font-size: ds(0.7rem); }

  .detail-band {
    margin: 0 0 14px;
  }

  .detail-tiles {
    display: grid;
    gap: 6px;
    grid-template-columns: repeat(2, minmax(0, 1fr));

    /* An odd tile out takes the whole line, so a grid never ends on a gap. */
    > :last-child:nth-child(odd) { grid-column: 1 / -1; }
  }

  /* A band title is a heading, a row label is a field name — they must not
     read alike (2026-09-30). */
  .band-title {
    color: #fff;
    font-size: ds(1rem);
    font-weight: 600;
    margin: 18px 0 6px;
  }

  /* Inside a folded section the row's own label does the naming, so the
     old headings hide — except the Places sub-labels, which tell Country
     of Origin from Set In from Filmed In. They stay in the DOM for
     in-page search and the tests. */
  :deep(.detail-section-body) {
    h4:not(.sub) { display: none; }
    h4.sub { font-size: ds(0.62rem); color: #9a9a9a; letter-spacing: 0.06em; text-transform: uppercase; margin: 6px 0 2px; }
    > div { margin-bottom: 0 !important; }
    .long-list { box-shadow: none; padding: 2px 0; max-height: none; margin-bottom: 0; }
    p { margin-bottom: 0; }
    .keywords-header, .tags-header { margin-bottom: 4px; }
    .web-link { color: #cd7fe8; }
  }

  .letterboxd-section {
    .letterboxd-film a {
      color: #fff;
      font-size: ds(0.9rem);
      text-decoration: none;

      &:active { color: #ccc; }
    }

    .letterboxd-summary {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      margin-top: 4px;
      padding: 4px 8px;
      border: 0;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.05);
      color: #ccc;
      font-size: ds(0.75rem);
      text-align: left;

      &:active { background: rgba(255, 255, 255, 0.12); }
    }

    .letterboxd-review {
      padding: 6px 8px;
      margin-top: 6px;
      border-left: 2px solid #ff8000; /* Letterboxd's orange */
      background: rgba(255, 255, 255, 0.05);
    }

    .letterboxd-review-date {
      font-size: ds(0.75rem);
      color: #ccc;
      text-decoration: none;

      &:active { color: #fff; }
    }

    .letterboxd-relog {
      display: block;
      width: 100%;
      min-height: 40px;
      margin-top: 8px;
      border: 1px solid #ff8000; /* Letterboxd's orange */
      border-radius: 6px;
      background: rgba(255, 128, 0, 0.1);
      color: #fff;
      font-size: ds(0.75rem);
      letter-spacing: 0.04em;
      text-transform: uppercase;

      &:active { background: rgba(255, 128, 0, 0.25); }
    }

    .letterboxd-stars-card.in-section { margin: 8px 0 0; }

    .letterboxd-review-text {
      margin-top: 4px;
      font-size: ds(0.85rem);
      line-height: 1.4;
      white-space: pre-line;
      color: #fff;
    }
  }

  .critics {
    .critic-review {
      padding: 6px 8px;
      margin-top: 6px;
      border-left: 2px solid #6fd39b; /* the film band's green */
      background: rgba(255, 255, 255, 0.05);
    }

    p { margin: 0; }

    .critic-role {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      color: #6fd39b;
      font-size: ds(0.62rem);
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }

    .critic-verdict {
      color: #fff;
      letter-spacing: 0;
      text-transform: none;
    }

    .cinemascore .critic-verdict { font-weight: 700; }

    .critic-byline {
      margin-top: 2px;
      color: #ccc;
      font-size: ds(0.75rem);
    }

    .critic-summary {
      margin-top: 4px;
      color: #fff;
      font-size: ds(0.85rem);
      line-height: 1.4;
    }

    .critic-link {
      display: inline-block;
      margin-top: 4px;
      color: #8cc8ff;
      font-size: ds(0.75rem);
      text-decoration: none;

      &:active { color: #fff; }
    }

    .critics-note, .critics-credit {
      margin-top: 6px;
      color: #ccc;
      font-size: ds(0.75rem);
    }

    .critics-credit { color: #aaa; }

    .critics-retry {
      margin-left: 0.4rem;
      padding: 2px 8px;
      border: 1px solid rgba(255, 255, 255, 0.3);
      border-radius: 4px;
      background: none;
      color: #fff;
      font-size: ds(0.75rem);

      &:active { background: rgba(255, 255, 255, 0.12); }
    }
  }

  .long-list {
    max-height: 150px;
    overflow-y: auto;
    padding: 6px;
    box-shadow: inset 0 0 5px -2px rgb(0 0 0 / 50%);

    a {
      white-space: nowrap;

      span {
        display: inline-block;
        text-decoration: none;
      }
    }
  }

  .keywords-header {
    margin-bottom: 2px;

    .keyword-edit-toggle {
      color: #fff;
      line-height: 1;
      min-width: 32px;
      min-height: 32px;

      i {
        font-size: ds(1rem);
      }
    }
  }

  .keyword-editor {
    padding: 8px;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.06);

    .keyword-chip-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 8px;
    }

    .keyword-chip {
      display: inline-flex;
      align-items: center;
      background: rgba(255, 255, 255, 0.15);
      color: #fff;
      padding: 4px 4px 4px 10px;
      border-radius: 999px;
      font-size: ds(0.85rem);
      line-height: 1.2;

      .keyword-chip-label {
        margin-right: 4px;
      }

      .keyword-chip-remove {
        background: rgba(0, 0, 0, 0.35);
        color: #fff;
        border: 0;
        width: 22px;
        height: 22px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0;

        i {
          font-size: ds(0.9rem);
          line-height: 1;
        }
      }
    }

    .keyword-add-row {
      margin-bottom: 8px;
    }

    .keyword-add-input {
      background: #1a1a1a;
      color: #fff;
      border: 1px solid #444;

      &::placeholder {
        color: #888;
      }
    }

    .keyword-suggestion-list {
      list-style: none;
      padding: 0;
      margin: 0 0 8px 0;
      max-height: 180px;
      overflow-y: auto;
      border: 1px solid #333;
      border-radius: 4px;
    }

    .keyword-suggestion-item {
      padding: 8px 10px;
      color: #fff;
      border-bottom: 1px solid #2a2a2a;
      display: flex;
      justify-content: space-between;
      align-items: center;

      &:last-child {
        border-bottom: 0;
      }

      &:active {
        background: rgba(255, 255, 255, 0.1);
      }
    }

    .keyword-create-new {
      width: 100%;
    }
  }

  .tags-header {
    margin-bottom: 2px;

    .web-link {
      color: #fff;
      line-height: 1;
      min-height: 28px;
      min-width: 28px;
      opacity: 0.8;
      &:active { opacity: 1; }
      i { font-size: ds(1rem); }
    }
    .tag-edit-toggle {
      color: #fff;
      line-height: 1;
      min-width: 32px;
      min-height: 32px;

      i {
        font-size: ds(1rem);
      }
    }
  }

  .tag-editor {
    padding: 8px;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.06);

    .viewing-block {
      border: 1px solid #2a2a2a;
      border-radius: 4px;
      margin-bottom: 8px;
      background: rgba(0, 0, 0, 0.25);

      &:last-child {
        margin-bottom: 0;
      }
    }

    .viewing-header {
      width: 100%;
      text-align: left;
      background: transparent;
      color: #fff;
      border: 0;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-height: 44px;

      .viewing-header-label {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: ds(0.9rem);

        i {
          font-size: ds(0.85rem);
        }
      }

      .viewing-medium {
        font-weight: 600;
      }

      .viewing-tag-preview {
        font-size: ds(0.75rem);
        color: #ccc;
        padding-left: 20px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 100%;
      }
    }

    .viewing-body {
      padding: 0 10px 10px 10px;
    }

    .tag-chip-list {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 8px;
    }

    .tag-chip {
      display: inline-flex;
      align-items: center;
      background: rgba(255, 255, 255, 0.15);
      color: #fff;
      padding: 4px 4px 4px 10px;
      border-radius: 999px;
      font-size: ds(0.85rem);
      line-height: 1.2;

      .tag-chip-label {
        margin-right: 4px;
      }

      .tag-chip-remove {
        background: rgba(0, 0, 0, 0.35);
        color: #fff;
        border: 0;
        width: 22px;
        height: 22px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0;

        i {
          font-size: ds(0.9rem);
          line-height: 1;
        }
      }
    }

    .tag-add-row {
      margin-bottom: 8px;
    }

    .tag-add-input {
      background: #1a1a1a;
      color: #fff;
      border: 1px solid #444;

      &::placeholder {
        color: #888;
      }
    }

    .tag-suggestion-list {
      list-style: none;
      padding: 0;
      margin: 0 0 8px 0;
      max-height: 180px;
      overflow-y: auto;
      border: 1px solid #333;
      border-radius: 4px;
    }

    .tag-suggestion-item {
      padding: 8px 10px;
      color: #fff;
      border-bottom: 1px solid #2a2a2a;
      display: flex;
      justify-content: space-between;
      align-items: center;

      &:last-child {
        border-bottom: 0;
      }

      &:active {
        background: rgba(255, 255, 255, 0.1);
      }
    }

    .tag-create-new {
      width: 100%;
    }
  }

  .ratings-and-comparison-wrapper {
    .ratings-section { min-width: 0; }
  }

  .ratings-section {
    .accordion { --bs-accordion-bg: transparent; --bs-accordion-border-color: transparent; }

    .accordion-item {
      background: transparent;
      border: 0;
    }

    /* One thin line per viewing: how and when on the left, the score and a
       chevron on the right. */
    .accordion-button {
      align-items: center;
      background-color: transparent;
      border-radius: 0 !important;
      color: #fff;
      gap: 8px;
      padding: 0.45rem 0.6rem;
      font-size: ds(0.85rem);

      &:not(.collapsed) { background-color: rgba(255, 255, 255, 0.05); color: #fff; box-shadow: none; }
      &:not(.collapsed) .viewing-chevron { transform: rotate(180deg); }
      &:active { background-color: rgba(255, 255, 255, 0.08); }
      &:focus { box-shadow: none; }
      &::after { display: none; }
    }

    .medium-and-date {
      align-items: baseline;
      color: #fff;
      display: flex;
      flex: 1 1 auto;
      gap: 8px;
      min-width: 0;
    }

    .viewing-date { white-space: nowrap; }

    .viewing-watch-number {
      color: #bbb;
      font-size: ds(0.72rem);
      white-space: nowrap;
    }

    .viewing-medium {
      background: rgba(255, 255, 255, 0.1);
      cursor: pointer;
      // A small chip, so the tap area reaches past it (40px tall) without
      // moving the line.
      position: relative;
      &::before { content: ''; inset: -12px -6px; position: absolute; }
      &:active { background: rgba(255, 255, 255, 0.25); color: #fff; }
      border-radius: 999px;
      color: #ddd;
      font-size: ds(0.62rem);
      letter-spacing: 0.04em;
      line-height: 1.6;
      // No overflow: hidden — it would clip the ::before tap area. The
      // mediums are a short fixed list, so nothing needs an ellipsis.
      padding: 0 8px;
      text-transform: uppercase;
      white-space: nowrap;
    }

    .viewing-score {
      flex: 0 0 auto;
      font-size: ds(0.95rem);
      font-variant-numeric: tabular-nums;
      font-weight: 700;
    }

    .viewing-chevron {
      color: #9a9a9a;
      flex: 0 0 auto;
      font-size: ds(0.7rem);
    }

    .accordion-body {
      padding: 2px 0.6rem 0.6rem;

      /* Edit and Delete as quiet outlines under the tiles; Delete keeps
         the warning tone in its text. The confirm step is unchanged. */
      .btn-secondary, .btn-warning {
        background: transparent;
        border: 1px solid rgba(255, 255, 255, 0.25);
        color: #fff;
        font-size: ds(0.75rem);
        &:active { background: rgba(255, 255, 255, 0.1); }
      }
      .btn-warning { border-color: rgba(255, 193, 7, 0.6); color: #ffc107; }
    }

    .criteria-grid {
      display: grid;
      gap: 4px;
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }

    .criterion {
      align-items: center;
      background: rgba(255, 255, 255, 0.05);
      border-radius: 6px;
      display: flex;
      flex-direction: column;
      gap: 1px;
      padding: ds(6px) 2px ds(5px);
    }

    .criterion-value {
      color: #fff;
      font-size: ds(1rem);
      font-variant-numeric: tabular-nums;
      font-weight: 700;
      line-height: 1.1;
    }

    .criterion-label {
      color: #ccc;
      font-size: ds(0.55rem);
      letter-spacing: 0.05em;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      text-transform: uppercase;
      white-space: nowrap;
    }
  }

  .small-count-bubble {
    bottom: 3px;
    /* 0.5rem was under the legibility floor; 0.62rem still sits inside the
       1rem line box, so lines don't grow. */
    font-size: ds(0.62rem);
    position: relative;
  }


  .letterboxd-actions {
    .letterboxd-status {
      .badge {
        font-size: ds(0.75rem);
        padding: 0.5rem 0.75rem;

        i {
          margin-right: 0.25rem;
        }
      }

      .bg-success {
        background-color: #00e054 !important; // Letterboxd green
      }
    }

    .letterboxd-buttons {
      .btn {
        font-size: ds(0.7rem);
        padding: 0.375rem 0.5rem;

        i {
          margin-right: 0.25rem;
          font-size: ds(0.8rem);
        }
      }

      .btn-outline-success {
        border-color: #00e054;
        color: #00e054;

        &:hover {
          background-color: #00e054;
          border-color: #00e054;
        }
      }
    }
  }
}

.loading-container {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 50vh;
}

// Alternate Media Section (Posters & Backdrops)
.alternate-media-section {
  .poster-options-grid,
  .backdrop-options-grid {
    gap: 0.5rem;
    padding: 0 0.5rem;
    min-height: 400px; // Fixed height to prevent jumping
  }

  .poster-options-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    align-content: start;
    min-height: 0;
    // Every poster TMDB has (232 for Raiders): the grid grows with the page
    // and the sentinel below it loads the next ones as you scroll. It used
    // to scroll inside a 26rem box, where the rows looked stacked.
  }

  .poster-options-sentinel {
    height: 1px;
  }

  .poster-options-count {
    color: #ccc;
    font-size: ds(0.78rem);
    text-align: center;
    margin: 0 0 0.4rem;
  }

  .backdrop-options-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
  }
}

.poster-option,
.backdrop-option {
  position: relative;
  cursor: pointer;
  border: 2px solid transparent;
  border-radius: 4px;
  overflow: hidden;
  transition: all 0.2s;

  &:active {
    border-color: #666;
  }

  &.selected {
    border-color: #ccc;
  }

  // The tile's aspect-ratio alone sets its size; the picture is laid over
  // it, so a row is its full height before (or without) the image loading.
  min-width: 0;

  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
}

.poster-option {
  aspect-ratio: 2/3;
}

.backdrop-option {
  aspect-ratio: 16/9;
}

/* Box Office History facts: label on the left, figure and a quiet note on the right. */
.box-office-history {
  margin: 0 0 0.5rem;
  > div {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.3rem 0;
    border-bottom: 1px solid rgba(255, 255, 255, 0.12);
    &:last-child { border-bottom: 0; }
  }
  dt { color: #ccc; font-weight: 400; font-size: ds(0.82rem); margin: 0; white-space: nowrap; }
  dd { margin: 0; text-align: right; color: white; font-size: ds(0.9rem); }
  .box-office-note { display: block; color: #ccc; font-size: ds(0.72rem); }
}
.box-office-footnote { color: #ccc; font-size: ds(0.74rem); margin: 0.25rem 0 0; }
.box-office-link {
  display: inline-block;
  color: #9fb8ff;
  font-size: ds(0.8rem);
  margin-top: 0.25rem;
  &:active { color: white; }
}
</style>