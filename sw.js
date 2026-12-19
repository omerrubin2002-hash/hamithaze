const CACHE_NAME = 'hamithaze-v15';
const MEDIA_CACHE = 'hamithaze-media-v3';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './icons/icon.svg',
  './icons/icon-maskable.svg',
  './js/app.js',
  './js/engine.js',
  './js/storage.js',
  './js/feedback.js',
  './js/transport.js',
  './js/ai-pack.js',
  './js/nano-banana.js',
  './js/party-modes.js',
  './js/social-modes.js',
  './js/qr.js',
  './js/room.js',
  './js/data/categories.js',
  './js/data/pairs.js',
  './js/data/locations.js',
  './js/data/questions.js',
  './js/data/party-games.js',
  './js/data/social-games.js',
  './data/prices-live.json',
];

const ALL_D20_IMAGES = [
  "./assets/d20/acoustic_guitar.jpg",
  "./assets/d20/air_conditioning.jpg",
  "./assets/d20/arak_drink.jpg",
  "./assets/d20/atari_cx40_joystick.jpg",
  "./assets/d20/backyard.jpg",
  "./assets/d20/baked_potato.jpg",
  "./assets/d20/bank_vault.jpg",
  "./assets/d20/barbecue_grill.jpg",
  "./assets/d20/basement.jpg",
  "./assets/d20/basketball_court.jpg",
  "./assets/d20/basque_cheesecake.jpg",
  "./assets/d20/bedroom.jpg",
  "./assets/d20/beer.jpg",
  "./assets/d20/belgian_waffle.jpg",
  "./assets/d20/blueprint.jpg",
  "./assets/d20/bmw_m4.jpg",
  "./assets/d20/buffalo_wing.jpg",
  "./assets/d20/bugatti_chiron.jpg",
  "./assets/d20/bungalow.jpg",
  "./assets/d20/bunker.jpg",
  "./assets/d20/burger.jpg",
  "./assets/d20/burj_khalifa.jpg",
  "./assets/d20/business_class.jpg",
  "./assets/d20/cactus.jpg",
  "./assets/d20/campfire.jpg",
  "./assets/d20/cheese.jpg",
  "./assets/d20/chess.jpg",
  "./assets/d20/choc_chip_cookie.jpg",
  "./assets/d20/churros.jpg",
  "./assets/d20/cinnamon_roll.jpg",
  "./assets/d20/cleaning.jpg",
  "./assets/d20/clown.jpg",
  "./assets/d20/coca_cola.jpg",
  "./assets/d20/cocktail.jpg",
  "./assets/d20/coconut.jpg",
  "./assets/d20/colosseum.jpg",
  "./assets/d20/compound_bow.jpg",
  "./assets/d20/computer_keyboard.jpg",
  "./assets/d20/concert.jpg",
  "./assets/d20/creme_brulee.jpg",
  "./assets/d20/cristiano_ronaldo.jpg",
  "./assets/d20/desalination.jpg",
  "./assets/d20/diego_maradona.jpg",
  "./assets/d20/disc_jockey.jpg",
  "./assets/d20/disneyland.jpg",
  "./assets/d20/dog.jpg",
  "./assets/d20/ducati_panigale_v4.jpg",
  "./assets/d20/e_reader.jpg",
  "./assets/d20/eiffel_tower.jpg",
  "./assets/d20/electric_kick_scooter.jpg",
  "./assets/d20/eran_zahavi.jpg",
  "./assets/d20/erling_haaland.jpg",
  "./assets/d20/espionage.jpg",
  "./assets/d20/espresso_machine.jpg",
  "./assets/d20/falafel.jpg",
  "./assets/d20/ferrari.jpg",
  "./assets/d20/fettuccine_alfredo.jpg",
  "./assets/d20/fiber_optic_communication.jpg",
  "./assets/d20/fire_pit.jpg",
  "./assets/d20/fireworks.jpg",
  "./assets/d20/first_aid_kit.jpg",
  "./assets/d20/fishing_rod.jpg",
  "./assets/d20/flight.jpg",
  "./assets/d20/flip_flops.jpg",
  "./assets/d20/food_truck.jpg",
  "./assets/d20/four_leaf_clover.jpg",
  "./assets/d20/french_fries.jpg",
  "./assets/d20/gamingpc.jpg",
  "./assets/d20/gavel.jpg",
  "./assets/d20/gelato_sundae.jpg",
  "./assets/d20/german_shepherd.jpg",
  "./assets/d20/gianluigi_buffon.jpg",
  "./assets/d20/glazed_donut.jpg",
  "./assets/d20/gold_bar.jpg",
  "./assets/d20/golden_retriever.jpg",
  "./assets/d20/gym.jpg",
  "./assets/d20/hammock.jpg",
  "./assets/d20/headphones.jpg",
  "./assets/d20/helicopter.jpg",
  "./assets/d20/home_cinema.jpg",
  "./assets/d20/hot_tub.jpg",
  "./assets/d20/hourglass.jpg",
  "./assets/d20/hummus.jpg",
  "./assets/d20/humvee.jpg",
  "./assets/d20/invisibility.jpg",
  "./assets/d20/iphone.jpg",
  "./assets/d20/jeep_wrangler.jpg",
  "./assets/d20/karaoke.jpg",
  "./assets/d20/katana.jpg",
  "./assets/d20/kebab.jpg",
  "./assets/d20/knafeh.jpg",
  "./assets/d20/koi_pond.jpg",
  "./assets/d20/kylian_mbapp.jpg",
  "./assets/d20/lamborghini_hurac_n.jpg",
  "./assets/d20/lamine_yamal.jpg",
  "./assets/d20/laser.jpg",
  "./assets/d20/laser_lighting_display.jpg",
  "./assets/d20/lightning.jpg",
  "./assets/d20/lionel_messi.jpg",
  "./assets/d20/loudspeaker.jpg",
  "./assets/d20/maldives.jpg",
  "./assets/d20/marshmallow.jpg",
  "./assets/d20/mask.jpg",
  "./assets/d20/meal_ready_to_eat.jpg",
  "./assets/d20/mercedes_benz_g_class.jpg",
  "./assets/d20/monobloc_chair.jpg",
  "./assets/d20/motorboat.jpg",
  "./assets/d20/mountain_bike.jpg",
  "./assets/d20/neymar.jpg",
  "./assets/d20/night_vision_device.jpg",
  "./assets/d20/nintendo_switch.jpg",
  "./assets/d20/oled.jpg",
  "./assets/d20/outdoor_cinema.jpg",
  "./assets/d20/parking_garage.jpg",
  "./assets/d20/parrot.jpg",
  "./assets/d20/party_bus.jpg",
  "./assets/d20/pel.jpg",
  "./assets/d20/pep_guardiola.jpg",
  "./assets/d20/phi_phi_islands.jpg",
  "./assets/d20/photography.jpg",
  "./assets/d20/picnic.jpg",
  "./assets/d20/pistachio_croissant.jpg",
  "./assets/d20/pizza.jpg",
  "./assets/d20/pizza_oven.jpg",
  "./assets/d20/playstation_5.jpg",
  "./assets/d20/pool.jpg",
  "./assets/d20/porsche_911.jpg",
  "./assets/d20/pretzel.jpg",
  "./assets/d20/profiteroles.jpg",
  "./assets/d20/refrigerator.jpg",
  "./assets/d20/rice_cake.jpg",
  "./assets/d20/robotic_vacuum_cleaner.jpg",
  "./assets/d20/rolls_royce_phantom_viii.jpg",
  "./assets/d20/ronaldinho.jpg",
  "./assets/d20/sailboat.jpg",
  "./assets/d20/santorini.jpg",
  "./assets/d20/security_hacker.jpg",
  "./assets/d20/serengeti.jpg",
  "./assets/d20/sergio_ramos.jpg",
  "./assets/d20/shakshouka.jpg",
  "./assets/d20/shawarma.jpg",
  "./assets/d20/shibuya_crossing.jpg",
  "./assets/d20/shish_kebab.jpg",
  "./assets/d20/sim_racing.jpg",
  "./assets/d20/sliced_bread.jpg",
  "./assets/d20/snorkeling.jpg",
  "./assets/d20/solar_panel.jpg",
  "./assets/d20/souffle.jpg",
  "./assets/d20/sports_car.jpg",
  "./assets/d20/starlink.jpg",
  "./assets/d20/steak.jpg",
  "./assets/d20/stock_market.jpg",
  "./assets/d20/subaru_leone.jpg",
  "./assets/d20/superhero.jpg",
  "./assets/d20/superyacht.jpg",
  "./assets/d20/sushi.jpg",
  "./assets/d20/taco.jpg",
  "./assets/d20/telepathy.jpg",
  "./assets/d20/teleportation.jpg",
  "./assets/d20/tent.jpg",
  "./assets/d20/tesla_model_s.jpg",
  "./assets/d20/tiki_bar.jpg",
  "./assets/d20/time_travel.jpg",
  "./assets/d20/times_square.jpg",
  "./assets/d20/tiramisu.jpg",
  "./assets/d20/toolbox.jpg",
  "./assets/d20/tree_house.jpg",
  "./assets/d20/turtle.jpg",
  "./assets/d20/unmanned_aerial_vehicle.jpg",
  "./assets/d20/virtual_reality_headset.jpg",
  "./assets/d20/volkswagen_type_2.jpg",
  "./assets/d20/volleyball.jpg",
  "./assets/d20/walkie_talkie.jpg",
  "./assets/d20/water_slide.jpg",
  "./assets/d20/watermelon.jpg",
  "./assets/d20/zermatt.jpg",
  "./assets/d20/zinedine_zidane.jpg",
  "./assets/d20/zlatan_ibrahimovi.jpg",
  "./assets/pg/ai_laptop.jpg",
  "./assets/pg/airpods_pro.jpg",
  "./assets/pg/apple_watch.jpg",
  "./assets/pg/bamba_snack.jpg",
  "./assets/pg/barber_haircut.jpg",
  "./assets/pg/blundstone_boots.jpg",
  "./assets/pg/chocolate_bar.jpg",
  "./assets/pg/cinema_hall.jpg",
  "./assets/pg/cinema_popcorn.jpg",
  "./assets/pg/city_bus.jpg",
  "./assets/pg/cottage_cheese.jpg",
  "./assets/pg/driving_lesson.jpg",
  "./assets/pg/eggs_carton.jpg",
  "./assets/pg/exam_hall.jpg",
  "./assets/pg/fifa_controller.jpg",
  "./assets/pg/gas_station.jpg",
  "./assets/pg/ice_cream_tub.jpg",
  "./assets/pg/iced_coffee.jpg",
  "./assets/pg/ikea_table.jpg",
  "./assets/pg/israel_train.jpg",
  "./assets/pg/israeli_passport.jpg",
  "./assets/pg/macbook_air.jpg",
  "./assets/pg/milk_carton.jpg",
  "./assets/pg/mount_hermon.jpg",
  "./assets/pg/music_streaming.jpg",
  "./assets/pg/nike_af1.jpg",
  "./assets/pg/parking_ticket.jpg",
  "./assets/pg/police_fine.jpg",
  "./assets/pg/power_bank.jpg",
  "./assets/pg/rayban_sunglasses.jpg",
  "./assets/pg/rollercoaster.jpg",
  "./assets/pg/streaming_tv.jpg",
  "./assets/pg/tel_aviv_apt.jpg",
  "./assets/pg/tel_aviv_taxi.jpg",
  "./assets/pg/wedding_envelope.jpg"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== MEDIA_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
      .then(() => {
        // קאשינג שקט ברקע של כל 163 התמונות לעבודה 100% אופליין בלי לעכב את הפתיחה
        caches.open(MEDIA_CACHE).then(async (cache) => {
          for (let i = 0; i < ALL_D20_IMAGES.length; i += 8) {
            const batch = ALL_D20_IMAGES.slice(i, i + 8);
            await Promise.allSettled(
              batch.map(async (url) => {
                const hit = await cache.match(url);
                if (!hit) await cache.add(url);
              })
            );
          }
        }).catch(() => {});
      })
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  const isFontOrExternalMedia =
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com' ||
    url.origin === 'https://upload.wikimedia.org' ||
    url.origin === 'https://thumb.wikimedia.org';
  const isSameOrigin = url.origin === self.location.origin;

  if (!isSameOrigin && !isFontOrExternalMedia) return;

  // תמונות מקומיות ב-assets/d20 ופונטים: Cache-First (0ms אונליין ואופליין!)
  const isLocalAssetImg = isSameOrigin && (url.pathname.includes('/assets/d20/') || url.pathname.includes('/assets/pg/'));
  if (isLocalAssetImg || isFontOrExternalMedia) {
    event.respondWith(
      caches.open(MEDIA_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request)
            .then((response) => {
              if (response && (response.status === 200 || response.type === 'opaque')) {
                cache.put(event.request, response.clone());
              }
              return response;
            })
            .catch(() => cached);
        })
      )
    );
    return;
  }

  // קובצי קוד האפליקציה (HTML/CSS/JS): Network-First עם גיבוי מיידי לקאש באופליין
  event.respondWith(
    fetch(event.request, { cache: 'no-cache' })
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, copy);
            if (event.request.mode === 'navigate') {
              cache.put('./index.html', response.clone());
            }
          });
        }
        return response;
      })
      .catch(() =>
        caches
          .match(event.request, { ignoreSearch: true })
          .then((cached) =>
            cached || (event.request.mode === 'navigate' ? caches.match('./index.html') : undefined)
          )
      )
  );
});
