# Specification changes agreed during schema design

This record captures decisions confirmed in the schema-design conversation that change or narrow the requirements in the original proposal and module specifications.

## 1. Shared desks and desk-based operator access

The original model placed every desk and listed location under a school. A desk admin had one school and could operate at multiple desks within it. Access to desk items, lost requests, claims, and handovers was defined by school. [Student specification, §§2, 3.1 and R11](<Student Module Full Specification.pdf>) · [Admin specification, §§3.1–3.2](<Admin Module Full Specification.pdf>) · [Assignment 1 SRS, FR2, FR6 and FR17](<Assignment1 Website Proposal with SRS - Campus Lost & Found.docx>)

**Agreed change.** A desk has a listed pickup location and an optional school affiliation. A shared desk, such as the Campus Café desk, can operate without a school. An operator can be assigned to multiple desks, and desk access follows those assignments. A found item records its original find location separately from its custody desk. A lost-request area can select a shared listed location directly or cover all listed locations affiliated with a school.

## 2. One reporter role for students, faculty or staff, and visitors

The Student module defined online lost and found reporting as student workflows. The Admin module let operators record staff and visitors as walk-in finders, while its desk-filed lost-request flow was for students. [Student specification, §§3.2, 8.1, 10–11 and 18](<Student Module Full Specification.pdf>) · [Admin specification, §§6.1 and 9.3](<Admin Module Full Specification.pdf>) · [Assignment 1 SRS, FR3, FR7 and FR15](<Assignment1 Website Proposal with SRS - Campus Lost & Found.docx>)

**Agreed change.** Students, faculty or staff, and visitors can submit both lost requests and found reports online or have the desk file either on their behalf. The login screen can offer a staff and visitor entry point, while the application gives all ordinary account holders the same reporter role and permissions. Participant type can be captured on a report when relevant. Desk operators and superadmins have separate operational roles.

## 3. A single user table without student-directory matching

The original specifications required student signup to match a university email to a CMS ID in a separate student directory. The directory supplied profile information and supported barcode and CMS ID lookups at the desk. [Student specification, §§3.1–3.2, 6.1 and 8.1–8.2](<Student Module Full Specification.pdf>) · [Admin specification, §§6.1, 9.3, 11.1 and 24.1](<Admin Module Full Specification.pdf>) · [Assignment 1 SRS, FR1, FR15, FR18 and FR23](<Assignment1 Website Proposal with SRS - Campus Lost & Found.docx>)

**Agreed change.** Maintain one `User` table for accounts and verify email during signup. Campus-directory confirmation, directory-maintained profiles, and barcode or CMS ID lookups through a student roster are removed from the core workflow. Desk staff can associate a report with an existing account or enter walk-in details on the report.

## 4. Walk-in contact details belong to the report

The original lost-request model required a student user and CMS ID, including for requests filed by a desk admin. Staff and visitor details were already supported on direct found-item intake. [Student specification, §§3.3–3.4](<Student Module Full Specification.pdf>) · [Admin specification, §§6.1 and 9.3](<Admin Module Full Specification.pdf>)

**Agreed change.** A walk-in without an account can have either report type filed with their name and available contact details on that report. The filing operator is recorded separately. Contact records are specific to each report, so a returning walk-in may provide the same details again.

## 5. Match emails extend to walk-in recipients

The original rule grouped all matching lost requests into one email per student and found item, sent to the student’s university email. [Student specification, §3.6, R9 and §§6.3–6.4](<Student Module Full Specification.pdf>) · [Assignment 1 SRS, FR13](<Assignment1 Website Proposal with SRS - Campus Lost & Found.docx>)

**Agreed change.** Group match alerts into one email per recipient and found item. The recipient can be a reporter’s account email or the contact email on a desk-filed request. Desk staff can review matches for walk-in requests that have no email address.

## 6. Automatic categorization with desk correction

The Assignment 1 proposal allowed the reporting user or an admin to change the suggested category. The later Student and Admin module specs narrowed correction to admins and called for automatic classification after intake. [Assignment 1 SRS, FR12](<Assignment1 Website Proposal with SRS - Campus Lost & Found.docx>) · [Student specification, R17–R18 and §6.2](<Student Module Full Specification.pdf>) · [Admin specification, §§6.1 and 8.3](<Admin Module Full Specification.pdf>)

**Agreed change relative to Assignment 1.** Use automatic classification with a desk-operator correction option. Uncertain results appear under **General**. This follows the later module specifications for who can correct a category.

## 7. Core workflows first

The full module specifications included embedding-based similarity ranking and superadmin configuration of email templates. [Student specification, §§6.2–6.3 and 10.1](<Student Module Full Specification.pdf>) · [Admin specification, §§18 and 24.2](<Admin Module Full Specification.pdf>)

**Agreed first-release scope.** Deliver reporting with photos, desk verification, competing claims, handovers, basic matching and email notifications first. Defer image-similarity ranking and editable email templates to a later phase. Automatic photo categorization is part of the core.
