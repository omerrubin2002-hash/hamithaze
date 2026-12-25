/**
 * קבוצות דמיון למיקומים (לפי סוף המזהה, בלי loc_). הן קובעות אילו מקומות דומים יופיעו יחד
 * ברשימת הניחוש, ולא מוצגות לשחקנים. קבוצות סמוכות דומות זו לזו, כי קבוצות קטנות מתאחדות
 * עם השכנה. מקום בלי קבוצה (חבילה אישית) מצטרף לסוף, ליד בתים ולינה.
 */
const GROUPS = {
  nature: 'places_05 places_11 places_13 holidays_15 nature_03 nature_08 nature_09 nature_12 family_05 leisure_06 leisure_13 dating_15 world_15 music_07',
  water: 'places_03 places_04 places_10 places_12 sports_04 sports_09 leisure_03 leisure_09 nature_04 spicy_07 spicy_08 spicy_14 world_02 world_05 world_14 army_11',
  animals: 'nature_01 nature_02 nature_05 nature_06 nature_07 nature_10 nature_11 nature_13 sports_13',
  sights: 'places_09 holidays_11 leisure_11 celebs_11 celebs_12 celebs_13 world_01 world_03 world_06 world_07 world_11 world_12',
  fun: 'leisure_02 leisure_10 leisure_12 gaming_01 gaming_04 gaming_06 gaming_10 gaming_11 gaming_12 gaming_14 sports_11 family_04 family_10 spicy_02 spicy_05',
  sports: 'sports_01 sports_02 sports_03 sports_05 sports_06 sports_08 sports_10 sports_12 sports_14 dating_09 cars_11',
  stage: 'media_02 media_06 media_07 media_10 music_01 music_06 music_09 music_10 music_11 music_12 leisure_05 leisure_07 spicy_09 celebs_01 celebs_07 fashion_03',
  studios: 'media_01 media_03 media_04 media_05 media_09 media_11 media_12 celebs_02 celebs_05 celebs_08 celebs_09 celebs_14 music_02 music_13 gaming_07 dating_04',
  offices: 'tech_01 tech_04 tech_08 tech_10 work_01 work_02 work_03 work_04 work_05 work_08 gaming_03 dating_12 objects_03 objects_05',
  authority: 'awkward_05 awkward_13 celebs_03 work_10 work_11 work_12 cars_01 dating_13 spicy_13',
  army: 'army_01 army_02 army_03 army_04 army_05 army_06 army_07 army_08 army_12 army_13 family_03',
  study: 'study_01 study_02 study_04 study_05 study_06 study_07 study_08 study_11 study_12 family_08 family_13',
  medical: 'objects_04 objects_08 objects_10 awkward_08 awkward_14 awkward_15 dating_16 family_12 fashion_09',
  beauty: 'fashion_02 fashion_04 fashion_06 fashion_08 fashion_10 fashion_13 objects_02 holidays_18',
  fashion: 'fashion_01 fashion_05 fashion_07 fashion_11 fashion_12 awkward_11 dating_03 places_06 places_07 objects_12 world_04',
  shops: 'tech_02 tech_06 tech_07 tech_09 tech_13 objects_09 objects_11 holidays_12 holidays_16 holidays_17 music_04 music_08 gaming_08 gaming_13',
  foodshops: 'food_03 food_04 places_02 desserts_street_01 desserts_street_03 desserts_street_12 desserts_street_14 dating_14 spicy_12 world_10',
  streetfood: 'food_01 food_06 food_09 desserts_street_02 desserts_street_05 desserts_street_06 desserts_street_09 desserts_street_13 desserts_street_15 spicy_10',
  restaurants: 'food_02 food_05 food_07 food_08 food_10 food_11 food_12 desserts_street_10 dating_02 dating_07 dating_11 spicy_04 holidays_01 holidays_14',
  industry: 'food_13 spicy_11 desserts_street_11 holidays_13 holidays_19 tech_11 tech_12 objects_06 objects_13 work_09 work_13',
  cars: 'objects_01 objects_07 cars_02 cars_03 cars_04 cars_06 cars_07 cars_08 cars_10 cars_12',
  transport: 'places_01 places_08 army_09 leisure_08 cars_05 cars_09 cars_13 awkward_04 family_09 family_14 world_13',
  home: 'study_03 study_13 leisure_01 leisure_04 world_08 world_09 spicy_03 family_07 family_11 family_15 gaming_02 awkward_01 awkward_09 awkward_12 holidays_07',
};

export const LOCATION_GROUP_ORDER = [...Object.keys(GROUPS), 'other'];

const groupById = new Map(
  Object.entries(GROUPS).flatMap(([group, ids]) => ids.split(' ').map((id) => [`loc_${id}`, group]))
);

export const locationGroupOf = (id) => groupById.get(id) || 'other';
