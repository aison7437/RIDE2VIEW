# R2H Preliminary Data Protection Assessment

**Status:** Preliminary engineering input; not a completed DPIA or legal opinion  
**Jurisdictional focus:** Kenya, with cross-border processing to be assessed  
**Clinical ingestion:** Disabled

## 1. Purpose and limitation

This document identifies privacy questions and engineering safeguards for Ride2Health. It is not a substitute for a formal Data Protection Impact Assessment, legal advice, ODPC engagement, or healthcare regulatory review.

## 2. Proposed processing purposes

Potential future purposes requiring separate assessment:
- Personal health record storage and retrieval.
- Patient-submitted health information.
- Import of laboratory and provider records.
- Medication and allergy record management.
- Sharing with a verified clinician or caregiver.
- AI-assisted explanation of health information.
- Security, fraud prevention, support, and service reliability.

Do not activate a purpose until its necessity, proportionality, lawful basis, additional sensitive-data conditions, recipients, retention, and safeguards are documented.

## 3. Data categories and minimization

Potential categories include identity linkage, contact details, health history, allergies, medication information, laboratory results, diagnoses, clinical documents, professional credentials, care relationships, consent evidence, access logs, and AI-derived content.

For each feature, specify the minimum required fields. Avoid collecting national identifiers, location, contacts, or unrelated profile information unless necessary and justified. Do not reuse health information for property ranking, advertising, mobility dispatch, or unrelated personalization.

## 4. Data subject and controller questions

Before launch, identify:
- Each legal entity determining purposes and means.
- Whether any provider or partner is a joint controller or processor.
- Controller/processor contracts and instructions.
- Privacy notices and contact point for rights requests.
- Processing activity register and records of recipients.
- Applicable ODPC registration obligations.
- Any required prior consultation or additional authorization.

Do not infer controller/processor status from product branding or hosting arrangements.

## 5. Lawful basis and consent

Create a purpose-by-purpose lawful-basis register. For sensitive health data, obtain legal confirmation of applicable additional conditions. If consent is used, ensure it is explicit where required, informed, specific, demonstrable, granular, and withdrawable. Do not bundle clinical processing consent with platform terms or marketing consent.

## 6. DPIA questions

The formal DPIA should assess:
- Necessity and proportionality of each processing operation.
- Risks to rights and freedoms, including discrimination, stigma, identity theft, financial harm, and loss of confidentiality.
- Large-scale or systematic processing and special-category/sensitive data.
- AI profiling, inference, automated decision-making, and human review.
- Children, guardians, people with limited capacity, and vulnerable users.
- Data sharing, onward disclosure, and third-party model providers.
- Cross-border hosting, support, backups, and subprocessors.
- Retention, correction, erasure, restriction, and portability.
- Security of APIs, mobile devices, credentials, databases, object storage, and backups.
- Breach detection, assessment, notification, and response.

## 7. Cross-border transfer

Map every location where data is stored, accessed, supported, backed up, or processed, including model providers and subprocessors. Assess applicable Kenyan transfer requirements and safeguards before transfer. Do not assume that a cloud region selection alone resolves transfer compliance.

## 8. Retention and data-subject rights

Define record-specific retention schedules with legal and clinical review. Build workflows for access, correction, portability, objection, restriction, erasure, withdrawal, complaints, and legal holds. Document when a record must be retained despite a withdrawal or deletion request and explain the basis to the individual.

## 9. AI-specific privacy assessment

- Use only information necessary for the requested health task.
- Do not send identifiable clinical data to a model provider without approved legal, contractual, security, and transfer safeguards.
- Disable provider training/retention where contractually available and verify configuration.
- Separate each subject's context and retrieval namespace.
- Treat documents and model outputs as untrusted content.
- Label AI-generated content and retain provenance.
- Provide meaningful uncertainty and limitations.
- Do not make high-impact decisions or present diagnosis/prescription without approved clinical governance and human oversight.
- Do not use health data to train general models without a separate, explicit and legally reviewed purpose and safeguards.

## 10. Kenya review checklist

Obtain qualified advice on the Data Protection Act, 2019 and applicable regulations, ODPC registration and DPIA requirements, health-data confidentiality and sector-specific rules, professional licensing, telemedicine/clinical-service requirements where relevant, breach obligations, and cross-border transfers. Verify current law and regulator guidance at the time of launch.

## 11. Approval gates

Production processing remains blocked until:
1. Data controller/processor roles are documented.
2. Lawful basis and sensitive-data conditions are approved per purpose.
3. Formal DPIA is completed and residual risks accepted by accountable leadership.
4. Required ODPC registration/consultation steps are completed.
5. Privacy notices, consent records, rights workflows, and retention schedules are approved.
6. Contracts and transfer safeguards for providers and subprocessors are executed.
7. Security and clinical governance gates pass.
8. Incident response and breach assessment procedures are tested.

**Review owners:** Product owner, security lead, Kenyan data-protection counsel, and qualified healthcare regulatory/clinical governance reviewers.
