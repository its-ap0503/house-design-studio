import type { StructureSettings } from '@/model/types';

export interface Place {
  name: string;
  lat: number;
  lon: number;
  /**
   * Earthquake zone and basic wind speed. For India from IS 1893 (Part 1): 2016, which is in force again since the 2025 edition was
   * withdrawn, and IS 875 (Part 3): 2015. For other countries the Indian zone that shakes about as much, to start from.
   */
  zone: StructureSettings['seismicZone'];
  wind: number;
}

const at = (name: string, lat: number, lon: number, zone: Place['zone'], wind: number): Place => ({ name, lat, lon, zone, wind });

/** Cities to pick from. Anywhere else can be typed in as latitude and longitude. */
export const PLACES: readonly Place[] = [
  at('Agra', 27.18, 78.01, 'III', 47), at('Ahmedabad', 23.03, 72.58, 'III', 39), at('Amritsar', 31.63, 74.87, 'IV', 47), at('Bengaluru', 12.97, 77.59, 'II', 33),
  at('Bhopal', 23.26, 77.41, 'II', 39), at('Bhubaneswar', 20.3, 85.82, 'III', 50), at('Chandigarh', 30.73, 76.78, 'IV', 47), at('Chennai', 13.08, 80.27, 'III', 50),
  at('Coimbatore', 11.02, 76.96, 'III', 39), at('Dehradun', 30.32, 78.03, 'IV', 47), at('Goa', 15.49, 73.83, 'III', 39), at('Guwahati', 26.14, 91.74, 'V', 50),
  at('Hyderabad', 17.39, 78.49, 'II', 44), at('Indore', 22.72, 75.86, 'III', 39), at('Jaipur', 26.91, 75.79, 'II', 47), at('Jodhpur', 26.24, 73.02, 'II', 47),
  at('Kochi', 9.93, 76.27, 'III', 39), at('Kolkata', 22.57, 88.36, 'III', 50), at('Lucknow', 26.85, 80.95, 'III', 47), at('Mumbai', 19.08, 72.88, 'III', 44),
  at('Mysuru', 12.3, 76.64, 'II', 33), at('Nagpur', 21.15, 79.09, 'II', 44), at('Nashik', 20.0, 73.79, 'III', 39), at('New Delhi', 28.61, 77.21, 'IV', 47),
  at('Patna', 25.59, 85.14, 'IV', 47), at('Pune', 18.52, 73.86, 'III', 39), at('Raipur', 21.25, 81.63, 'II', 39), at('Ranchi', 23.34, 85.31, 'II', 39),
  at('Shimla', 31.1, 77.17, 'IV', 39), at('Srinagar', 34.08, 74.8, 'V', 39), at('Surat', 21.17, 72.83, 'III', 44), at('Thiruvananthapuram', 8.52, 76.94, 'III', 39),
  at('Udaipur', 24.58, 73.71, 'II', 47), at('Varanasi', 25.32, 82.97, 'III', 47), at('Visakhapatnam', 17.69, 83.22, 'II', 50),
  at('Kathmandu', 27.72, 85.32, 'V', 47), at('Colombo', 6.93, 79.86, 'II', 38), at('Dhaka', 23.81, 90.41, 'IV', 55), at('Dubai', 25.2, 55.27, 'III', 45),
  at('Singapore', 1.35, 103.82, 'II', 33), at('London', 51.51, -0.13, 'none', 38), at('New York', 40.71, -74.01, 'III', 45), at('San Francisco', 37.77, -122.42, 'V', 42),
  at('Toronto', 43.65, -79.38, 'II', 40), at('Sydney', -33.87, 151.21, 'II', 45), at('Melbourne', -37.81, 144.96, 'III', 45), at('Berlin', 52.52, 13.4, 'none', 38),
  at('Paris', 48.86, 2.35, 'none', 38), at('Tokyo', 35.68, 139.69, 'V', 50), at('Johannesburg', -26.2, 28.05, 'II', 36),
];
