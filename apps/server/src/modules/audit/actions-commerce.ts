import type { AuditRule } from "./actions-shared.js";

export const commerceAuditRules: AuditRule[] = [
  // The store (PRD 93, part A): products, categories, the settings, and
  // adding the system pages (details.added lists the slugs it added).
  {
    method: "POST",
    path: "/api/admin/store/products",
    action: "store.product_created",
    target: { type: "product", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/store/products/{productId}",
    action: "store.product_updated",
    target: { type: "product", param: "productId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/store/products/{productId}",
    action: "store.product_deleted",
    target: { type: "product", param: "productId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/categories",
    action: "store.category_created",
    target: { type: "category", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/store/categories/{categoryId}",
    action: "store.category_updated",
    target: { type: "category", param: "categoryId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/store/categories/{categoryId}",
    action: "store.category_deleted",
    target: { type: "category", param: "categoryId" },
  },
  {
    method: "PUT",
    path: "/api/admin/store/category-order",
    action: "store.categories_reordered",
  },
  {
    method: "PUT",
    path: "/api/admin/store/settings",
    action: "store.settings_updated",
  },
  {
    method: "POST",
    path: "/api/admin/store/pages",
    action: "store.pages_added",
  },
  // Removing the template's unedited sample products (PRD 98); details
  // hold the counts removed and kept.
  {
    method: "DELETE",
    path: "/api/admin/store/samples",
    action: "store.samples_removed",
  },
  // Putting a course on sale alone, or taking it off (PRD 99, part C1);
  // details hold the price, whether it's on sale and its product.
  {
    method: "PUT",
    path: "/api/admin/store/courses/{courseId}/sale",
    action: "store.course_sale_updated",
    target: { type: "course", param: "courseId" },
  },
  // Courses (PRD 99, part A): a course, its outline and lessons (a lesson's
  // page is recorded as the page's own changes are), and adding the course
  // pages.
  {
    method: "POST",
    path: "/api/admin/courses",
    action: "course.created",
    target: { type: "course", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/courses/{courseId}",
    action: "course.updated",
    target: { type: "course", param: "courseId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/courses/{courseId}",
    action: "course.deleted",
    target: { type: "course", param: "courseId" },
  },
  {
    method: "PUT",
    path: "/api/admin/courses/{courseId}/outline",
    action: "course.outline_updated",
    target: { type: "course", param: "courseId" },
  },
  {
    method: "POST",
    path: "/api/admin/courses/{courseId}/lessons",
    action: "course.lesson_added",
    target: { type: "lesson", response: "lesson.id" },
  },
  {
    method: "PUT",
    path: "/api/admin/courses/{courseId}/lessons/{lessonId}",
    action: "course.lesson_updated",
    target: { type: "lesson", param: "lessonId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/courses/{courseId}/lessons/{lessonId}",
    action: "course.lesson_deleted",
    target: { type: "lesson", param: "lessonId" },
  },
  {
    method: "POST",
    path: "/api/admin/course-pages",
    action: "course.pages_added",
  },
  // Courses (PRD 99, part B1): a course's cohorts and its students.
  {
    method: "POST",
    path: "/api/admin/courses/{courseId}/cohorts",
    action: "course.cohort_created",
    target: { type: "cohort", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/courses/{courseId}/cohorts/{cohortId}",
    action: "course.cohort_updated",
    target: { type: "cohort", param: "cohortId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/courses/{courseId}/cohorts/{cohortId}",
    action: "course.cohort_deleted",
    target: { type: "cohort", param: "cohortId" },
  },
  {
    method: "POST",
    path: "/api/admin/courses/{courseId}/students",
    action: "course.student_enrolled",
    target: { type: "enrolment", response: "enrolmentId" },
  },
  {
    method: "PUT",
    path: "/api/admin/courses/{courseId}/students/{enrolmentId}",
    action: "course.student_updated",
    target: { type: "enrolment", param: "enrolmentId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/courses/{courseId}/students/{enrolmentId}",
    action: "course.student_removed",
    target: { type: "enrolment", param: "enrolmentId" },
  },
  {
    method: "POST",
    path: "/api/admin/courses/{courseId}/cohorts/{cohortId}/cohortless",
    action: "course.students_moved",
    target: { type: "cohort", param: "cohortId" },
  },
  // Courses (PRD 99, part C2). An import records its counts, never the
  // file: a student file holds names and addresses.
  {
    method: "POST",
    path: "/api/admin/course-imports",
    action: "course.imported",
    target: { type: "course_import", response: "id" },
    routeDetails: true,
  },
  {
    method: "PUT",
    path: "/api/admin/courses/{courseId}/translations/{language}",
    action: "course.translation_saved",
    target: { type: "course", param: "courseId" },
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/courses/{courseId}/translations/{language}/publish",
    action: "course.translation_published",
    target: { type: "course", param: "courseId" },
  },
  {
    method: "POST",
    path: "/api/admin/courses/{courseId}/translations/{language}/unpublish",
    action: "course.translation_unpublished",
    target: { type: "course", param: "courseId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/courses/{courseId}/translations/{language}",
    action: "course.translation_deleted",
    target: { type: "course", param: "courseId" },
  },
  {
    method: "PUT",
    path: "/api/admin/course-words/{language}",
    action: "course.words_saved",
    routeDetails: true,
  },
  // Checkout (PRD 93, part B): discount codes.
  {
    method: "POST",
    path: "/api/admin/store/discounts",
    action: "store.discount_created",
    target: { type: "discount", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/store/discounts/{discountId}",
    action: "store.discount_updated",
    target: { type: "discount", param: "discountId" },
  },
  // Running the orders (PRD 93, part C). A refund here is the request to
  // Stripe; the webhook marks the order refunded.
  {
    method: "POST",
    path: "/api/admin/store/orders/{orderId}/fulfil",
    action: "store.order_fulfilled",
    target: { type: "order", param: "orderId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/orders/{orderId}/cancel",
    action: "store.order_cancelled",
    target: { type: "order", param: "orderId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/orders/{orderId}/refund",
    action: "store.order_refund_requested",
    target: { type: "order", param: "orderId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/orders/{orderId}/notes",
    action: "store.order_note_added",
    target: { type: "order", param: "orderId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/orders/{orderId}/downloads",
    action: "store.order_downloads_sent",
    target: { type: "order", param: "orderId" },
  },
  // An invoice's buyer details corrected (PRD 147, part C3).
  {
    method: "PUT",
    path: "/api/admin/store/orders/{orderId}/invoice",
    action: "store.invoice_updated",
    target: { type: "order", param: "orderId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/store/products/{productId}/suggestion",
    action: "store.product_suggestion_dismissed",
    target: { type: "product", param: "productId" },
  },
  // License keys (PRD 150, part A): a product's setting, and a key turned
  // off, on, or freed of one activation.
  {
    method: "PUT",
    path: "/api/admin/store/products/{productId}/license",
    action: "store.license_setting_saved",
    target: { type: "product", param: "productId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/licenses/{licenseId}/disable",
    action: "license.disabled",
    target: { type: "license", param: "licenseId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/licenses/{licenseId}/enable",
    action: "license.enabled",
    target: { type: "license", param: "licenseId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/store/licenses/{licenseId}/activations/{activationId}",
    action: "license.activation_removed",
    target: { type: "license", param: "licenseId" },
  },
  // Part B: a plan's setting (the route names the plan and how many keys
  // it made or stopped), and a workspace's owner freeing a device from its
  // plan key in Account → Billing.
  {
    method: "PUT",
    path: "/api/admin/store/license-plans/{planId}",
    action: "store.license_plan_saved",
    routeDetails: true,
  },
  {
    method: "DELETE",
    path: "/api/organizations/{organizationId}/billing/license/activations/{activationId}",
    action: "organization.license_activation_removed",
    target: { type: "organization", param: "organizationId" },
    everyone: true,
  },
  // Bookings (PRD 153, part A): booking types, the host's hours and time
  // off, and a booking the host cancelled.
  {
    method: "POST",
    path: "/api/admin/bookings/types",
    action: "booking.type_created",
    target: { type: "booking_type", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/bookings/types/{typeId}",
    action: "booking.type_saved",
    target: { type: "booking_type", param: "typeId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/bookings/types/{typeId}",
    action: "booking.type_deleted",
    target: { type: "booking_type", param: "typeId" },
  },
  {
    method: "PUT",
    path: "/api/admin/bookings/availability",
    action: "booking.availability_saved",
  },
  {
    method: "POST",
    path: "/api/admin/bookings/time-off",
    action: "booking.time_off_added",
  },
  {
    method: "DELETE",
    path: "/api/admin/bookings/time-off/{timeOffId}",
    action: "booking.time_off_removed",
  },
  {
    method: "POST",
    path: "/api/admin/bookings/{bookingId}/cancel",
    action: "booking.cancelled",
    target: { type: "booking", param: "bookingId" },
  },
  // The host's calendar (PRD 153, part B). Its address is a secret, so
  // these record only what the route sets: the calendar's host and how
  // many busy times it read, never the body.
  {
    method: "PUT",
    path: "/api/admin/bookings/calendar",
    action: "booking.calendar_saved",
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/bookings/calendar/sync",
    action: "booking.calendar_synced",
    routeDetails: true,
  },
  {
    method: "DELETE",
    path: "/api/admin/bookings/calendar",
    action: "booking.calendar_removed",
    routeDetails: true,
  },
  // Packages of sessions (PRD 153, part B2), and a session added to or
  // taken off one buyer's package: the route records the change and what
  // was left, never the buyer.
  {
    method: "POST",
    path: "/api/admin/bookings/packages",
    action: "booking.package_created",
    target: { type: "booking_package", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/bookings/packages/{packageId}",
    action: "booking.package_saved",
    target: { type: "booking_package", param: "packageId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/bookings/packages/{packageId}",
    action: "booking.package_deleted",
    target: { type: "booking_package", param: "packageId" },
  },
  {
    method: "POST",
    path: "/api/admin/bookings/credits/{creditId}/adjust",
    action: "booking.credits_adjusted",
    target: { type: "booking_credit", param: "creditId" },
    routeDetails: true,
  },
  // Credit / token wallet (PRD 169): manual admin balance adjustments.
  {
    method: "POST",
    path: "/api/admin/credits/adjust",
    action: "credits.adjusted",
    target: { type: "organization", response: "organizationId" },
  },
];
