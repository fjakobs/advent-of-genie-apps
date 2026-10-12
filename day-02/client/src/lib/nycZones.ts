// Approximate NYC ZIP-code centroids + neighborhood names used to place
// delivery activity on the map. This is public geographic reference data
// (ZIP centroids), NOT invented delivery metrics — all delivery numbers come
// from the live query results keyed by ZIP.

export interface ZoneMeta {
  name: string;
  borough: string;
  lat: number;
  lng: number;
}

export const NYC_ZONES: Record<number, ZoneMeta> = {
  // Manhattan
  10001: { name: 'Chelsea / Penn', borough: 'Manhattan', lat: 40.75, lng: -73.997 },
  10002: { name: 'Lower East Side', borough: 'Manhattan', lat: 40.7168, lng: -73.987 },
  10003: { name: 'East Village / Union Sq', borough: 'Manhattan', lat: 40.7318, lng: -73.9893 },
  10004: { name: 'Battery / Financial', borough: 'Manhattan', lat: 40.6996, lng: -74.0412 },
  10005: { name: 'Financial District', borough: 'Manhattan', lat: 40.7061, lng: -74.0086 },
  10006: { name: 'Financial District', borough: 'Manhattan', lat: 40.7093, lng: -74.0132 },
  10007: { name: 'Tribeca / Civic Center', borough: 'Manhattan', lat: 40.7142, lng: -74.0075 },
  10009: { name: 'East Village', borough: 'Manhattan', lat: 40.7262, lng: -73.9785 },
  10010: { name: 'Gramercy / Flatiron', borough: 'Manhattan', lat: 40.7389, lng: -73.9826 },
  10011: { name: 'Chelsea', borough: 'Manhattan', lat: 40.7424, lng: -74.0 },
  10012: { name: 'SoHo / NoHo', borough: 'Manhattan', lat: 40.7255, lng: -73.9983 },
  10013: { name: 'Tribeca / SoHo', borough: 'Manhattan', lat: 40.7201, lng: -74.0048 },
  10014: { name: 'West Village', borough: 'Manhattan', lat: 40.7342, lng: -74.0063 },
  10016: { name: 'Murray Hill', borough: 'Manhattan', lat: 40.7462, lng: -73.9782 },
  10017: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7522, lng: -73.9725 },
  10018: { name: 'Garment District', borough: 'Manhattan', lat: 40.7549, lng: -73.9929 },
  10019: { name: "Hell's Kitchen", borough: 'Manhattan', lat: 40.7657, lng: -73.9871 },
  10020: { name: 'Rockefeller Center', borough: 'Manhattan', lat: 40.7587, lng: -73.9787 },
  10021: { name: 'Upper East Side', borough: 'Manhattan', lat: 40.7695, lng: -73.9591 },
  10022: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7585, lng: -73.9679 },
  10023: { name: 'Upper West Side', borough: 'Manhattan', lat: 40.7765, lng: -73.9822 },
  10024: { name: 'Upper West Side', borough: 'Manhattan', lat: 40.7861, lng: -73.9756 },
  10025: { name: 'Upper West Side', borough: 'Manhattan', lat: 40.7986, lng: -73.9683 },
  10026: { name: 'Harlem', borough: 'Manhattan', lat: 40.8023, lng: -73.9527 },
  10027: { name: 'Morningside Heights', borough: 'Manhattan', lat: 40.8113, lng: -73.9535 },
  10028: { name: 'Upper East Side', borough: 'Manhattan', lat: 40.7764, lng: -73.9533 },
  10029: { name: 'East Harlem', borough: 'Manhattan', lat: 40.7918, lng: -73.9441 },
  10030: { name: 'Harlem', borough: 'Manhattan', lat: 40.8182, lng: -73.9426 },
  10031: { name: 'Hamilton Heights', borough: 'Manhattan', lat: 40.8252, lng: -73.9502 },
  10032: { name: 'Washington Heights', borough: 'Manhattan', lat: 40.8384, lng: -73.9425 },
  10033: { name: 'Washington Heights', borough: 'Manhattan', lat: 40.8503, lng: -73.9339 },
  10034: { name: 'Inwood', borough: 'Manhattan', lat: 40.8676, lng: -73.9245 },
  10035: { name: 'East Harlem', borough: 'Manhattan', lat: 40.8022, lng: -73.9303 },
  10036: { name: 'Times Square', borough: 'Manhattan', lat: 40.7596, lng: -73.9899 },
  10037: { name: 'Harlem', borough: 'Manhattan', lat: 40.8131, lng: -73.9375 },
  10038: { name: 'South Street Seaport', borough: 'Manhattan', lat: 40.7092, lng: -74.0023 },
  10039: { name: 'Harlem', borough: 'Manhattan', lat: 40.8266, lng: -73.9369 },
  10040: { name: 'Fort George', borough: 'Manhattan', lat: 40.8584, lng: -73.9299 },
  10044: { name: 'Roosevelt Island', borough: 'Manhattan', lat: 40.7616, lng: -73.9505 },
  10065: { name: 'Lenox Hill', borough: 'Manhattan', lat: 40.7646, lng: -73.9626 },
  10069: { name: 'Lincoln Square', borough: 'Manhattan', lat: 40.7759, lng: -73.9903 },
  10075: { name: 'Upper East Side', borough: 'Manhattan', lat: 40.7733, lng: -73.9565 },
  10103: { name: 'Midtown', borough: 'Manhattan', lat: 40.7607, lng: -73.9782 },
  10110: { name: 'Midtown', borough: 'Manhattan', lat: 40.7541, lng: -73.9819 },
  10111: { name: 'Rockefeller Center', borough: 'Manhattan', lat: 40.7591, lng: -73.9782 },
  10112: { name: 'Rockefeller Center', borough: 'Manhattan', lat: 40.7592, lng: -73.9793 },
  10115: { name: 'Morningside', borough: 'Manhattan', lat: 40.8111, lng: -73.9634 },
  10119: { name: 'Penn Station', borough: 'Manhattan', lat: 40.7503, lng: -73.9934 },
  10128: { name: 'Upper East Side', borough: 'Manhattan', lat: 40.7816, lng: -73.9502 },
  10152: { name: 'Midtown East', borough: 'Manhattan', lat: 40.758, lng: -73.9719 },
  10153: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7633, lng: -73.9723 },
  10154: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7576, lng: -73.9721 },
  10162: { name: 'Upper East Side', borough: 'Manhattan', lat: 40.769, lng: -73.9493 },
  10165: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7518, lng: -73.9783 },
  10167: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7546, lng: -73.9752 },
  10168: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7515, lng: -73.9772 },
  10169: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7549, lng: -73.9755 },
  10170: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7524, lng: -73.9755 },
  10171: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7556, lng: -73.9736 },
  10172: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7554, lng: -73.9736 },
  10173: { name: 'Midtown', borough: 'Manhattan', lat: 40.7542, lng: -73.9797 },
  10174: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7518, lng: -73.9742 },
  10177: { name: 'Midtown East', borough: 'Manhattan', lat: 40.7556, lng: -73.9757 },
  10199: { name: 'Penn / Hudson Yards', borough: 'Manhattan', lat: 40.7506, lng: -73.9977 },
  10271: { name: 'Financial District', borough: 'Manhattan', lat: 40.7083, lng: -74.0101 },
  10278: { name: 'Civic Center', borough: 'Manhattan', lat: 40.7141, lng: -74.0043 },
  10280: { name: 'Battery Park City', borough: 'Manhattan', lat: 40.7089, lng: -74.0162 },
  10282: { name: 'Battery Park City', borough: 'Manhattan', lat: 40.7168, lng: -74.0146 },

  // Queens
  11101: { name: 'Long Island City', borough: 'Queens', lat: 40.75, lng: -73.936 },
  11102: { name: 'Astoria', borough: 'Queens', lat: 40.7712, lng: -73.9262 },
  11103: { name: 'Astoria', borough: 'Queens', lat: 40.7626, lng: -73.9132 },
  11104: { name: 'Sunnyside', borough: 'Queens', lat: 40.7439, lng: -73.9213 },
  11105: { name: 'Astoria', borough: 'Queens', lat: 40.7786, lng: -73.9064 },
  11106: { name: 'Astoria', borough: 'Queens', lat: 40.7619, lng: -73.9315 },
  11109: { name: 'Long Island City', borough: 'Queens', lat: 40.7462, lng: -73.9573 },
  11354: { name: 'Flushing', borough: 'Queens', lat: 40.7678, lng: -73.8276 },
  11355: { name: 'Flushing', borough: 'Queens', lat: 40.7515, lng: -73.8203 },
  11368: { name: 'Corona', borough: 'Queens', lat: 40.7498, lng: -73.8529 },
  11369: { name: 'East Elmhurst', borough: 'Queens', lat: 40.7627, lng: -73.8726 },
  11370: { name: 'Jackson Heights', borough: 'Queens', lat: 40.7646, lng: -73.8893 },
  11371: { name: 'LaGuardia Airport', borough: 'Queens', lat: 40.7747, lng: -73.8724 },
  11372: { name: 'Jackson Heights', borough: 'Queens', lat: 40.7515, lng: -73.8832 },
  11375: { name: 'Forest Hills', borough: 'Queens', lat: 40.7211, lng: -73.846 },
  11377: { name: 'Woodside', borough: 'Queens', lat: 40.7447, lng: -73.9052 },
  11378: { name: 'Maspeth', borough: 'Queens', lat: 40.7249, lng: -73.9091 },
  11385: { name: 'Ridgewood', borough: 'Queens', lat: 40.7004, lng: -73.8882 },
  11411: { name: 'Cambria Heights', borough: 'Queens', lat: 40.6947, lng: -73.7367 },
  11413: { name: 'Springfield Gardens', borough: 'Queens', lat: 40.6703, lng: -73.7524 },
  11420: { name: 'South Ozone Park', borough: 'Queens', lat: 40.6749, lng: -73.8155 },
  11422: { name: 'Rosedale', borough: 'Queens', lat: 40.6601, lng: -73.7352 },
  11430: { name: 'JFK Airport', borough: 'Queens', lat: 40.6459, lng: -73.7858 },
  11432: { name: 'Jamaica', borough: 'Queens', lat: 40.7149, lng: -73.7935 },
  11434: { name: 'Jamaica', borough: 'Queens', lat: 40.6766, lng: -73.776 },
  11693: { name: 'Far Rockaway', borough: 'Queens', lat: 40.5921, lng: -73.8126 },

  // Brooklyn
  11201: { name: 'Brooklyn Heights', borough: 'Brooklyn', lat: 40.6945, lng: -73.9903 },
  11205: { name: 'Fort Greene', borough: 'Brooklyn', lat: 40.6945, lng: -73.9663 },
  11206: { name: 'Williamsburg / Bushwick', borough: 'Brooklyn', lat: 40.7018, lng: -73.9426 },
  11207: { name: 'East New York', borough: 'Brooklyn', lat: 40.6713, lng: -73.8942 },
  11211: { name: 'Williamsburg', borough: 'Brooklyn', lat: 40.7134, lng: -73.9571 },
  11215: { name: 'Park Slope', borough: 'Brooklyn', lat: 40.6673, lng: -73.985 },
  11216: { name: 'Bedford-Stuyvesant', borough: 'Brooklyn', lat: 40.6809, lng: -73.9494 },
  11217: { name: 'Boerum Hill', borough: 'Brooklyn', lat: 40.6821, lng: -73.9787 },
  11218: { name: 'Kensington', borough: 'Brooklyn', lat: 40.6436, lng: -73.9762 },
  11220: { name: 'Sunset Park', borough: 'Brooklyn', lat: 40.6414, lng: -74.0133 },
  11221: { name: 'Bushwick', borough: 'Brooklyn', lat: 40.6914, lng: -73.9279 },
  11222: { name: 'Greenpoint', borough: 'Brooklyn', lat: 40.7281, lng: -73.9479 },
  11225: { name: 'Crown Heights', borough: 'Brooklyn', lat: 40.6625, lng: -73.9545 },
  11226: { name: 'Flatbush', borough: 'Brooklyn', lat: 40.6464, lng: -73.9569 },
  11228: { name: 'Dyker Heights', borough: 'Brooklyn', lat: 40.6174, lng: -74.012 },
  11229: { name: 'Sheepshead Bay', borough: 'Brooklyn', lat: 40.6002, lng: -73.9452 },
  11231: { name: 'Red Hook / Carroll Gardens', borough: 'Brooklyn', lat: 40.6782, lng: -74.0045 },
  11232: { name: 'Greenwood', borough: 'Brooklyn', lat: 40.6579, lng: -73.9986 },
  11233: { name: 'Bedford-Stuyvesant', borough: 'Brooklyn', lat: 40.6782, lng: -73.9201 },
  11234: { name: 'Flatlands', borough: 'Brooklyn', lat: 40.6221, lng: -73.9242 },
  11235: { name: 'Brighton Beach', borough: 'Brooklyn', lat: 40.5834, lng: -73.9496 },
  11237: { name: 'Bushwick', borough: 'Brooklyn', lat: 40.7041, lng: -73.9208 },
  11238: { name: 'Prospect Heights', borough: 'Brooklyn', lat: 40.6792, lng: -73.9642 },
  11249: { name: 'Williamsburg', borough: 'Brooklyn', lat: 40.7142, lng: -73.9633 },

  // Bronx
  10451: { name: 'South Bronx', borough: 'Bronx', lat: 40.8205, lng: -73.9227 },
  10452: { name: 'Highbridge', borough: 'Bronx', lat: 40.8378, lng: -73.9231 },
  10453: { name: 'Morris Heights', borough: 'Bronx', lat: 40.8525, lng: -73.9124 },
  10456: { name: 'Morrisania', borough: 'Bronx', lat: 40.8301, lng: -73.9087 },
  10457: { name: 'Tremont', borough: 'Bronx', lat: 40.8471, lng: -73.8993 },
  10458: { name: 'Fordham', borough: 'Bronx', lat: 40.8625, lng: -73.889 },
  10463: { name: 'Riverdale', borough: 'Bronx', lat: 40.8807, lng: -73.9065 },
  10467: { name: 'Norwood', borough: 'Bronx', lat: 40.8745, lng: -73.8793 },
  10468: { name: 'Kingsbridge', borough: 'Bronx', lat: 40.8676, lng: -73.9006 },
};

export function zoneFor(zip: number): ZoneMeta | undefined {
  return NYC_ZONES[zip];
}

export function zoneName(zip: number): string {
  return NYC_ZONES[zip]?.name ?? `ZIP ${zip}`;
}

export function boroughFor(zip: number): string {
  return NYC_ZONES[zip]?.borough ?? 'Other';
}

export const BOROUGH_ORDER = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx'] as const;
