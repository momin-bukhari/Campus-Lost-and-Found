export function areaKey(area) {
  return area.schoolId ? 'school:' + area.schoolId : 'location:' + area.locationId
}

export function areaLabel(area) {
  return area.school ? 'Whole school · ' + area.school.name : area.location?.name ?? 'Location unavailable'
}
