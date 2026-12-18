from fastapi import APIRouter

from app.api.v1.admin_knowledge import admin_knowledge_router
from app.api.v1.admin_learning import admin_learning_router
from app.api.v1.admin_overview import admin_overview_router
from app.api.v1.admin_problems import admin_languages_router, admin_problems_router
from app.api.v1.admin_users import admin_teachers_router, admin_users_router
from app.api.v1.certificates import certificates_router
from app.api.v1.demo import demo_router
from app.api.v1.execution_worker import execution_status_router, execution_worker_router
from app.api.v1.growth import growth_router
from app.api.v1.health import meta_router
from app.api.v1.learning import phase5_learning_router
from app.api.v1.mentor import mentor_router
from app.api.v1.notifications import notifications_router, teacher_announcements_router
from app.api.v1.problem_comments import problem_comments_router
from app.api.v1.problems import languages_router, problems_router
from app.api.v1.profiles import router as profiles_router
from app.api.v1.social import social_router
from app.api.v1.student_classroom import student_classroom_router
from app.api.v1.submissions import submissions_router, workspace_router
from app.api.v1.teacher import teacher_classroom_router
from app.api.v1.telemetry import telemetry_router
from app.api.v1.users import teacher_identity_router, users_router
from app.api.v1.verifications import learning_router, verifications_router

api_v1_router = APIRouter(prefix="/api/v1")
api_v1_router.include_router(meta_router)
api_v1_router.include_router(demo_router)
api_v1_router.include_router(users_router)
api_v1_router.include_router(profiles_router)
api_v1_router.include_router(teacher_identity_router)
api_v1_router.include_router(admin_users_router)
api_v1_router.include_router(admin_teachers_router)
api_v1_router.include_router(languages_router)
api_v1_router.include_router(problems_router)
api_v1_router.include_router(problem_comments_router)
api_v1_router.include_router(submissions_router)
api_v1_router.include_router(execution_status_router)
api_v1_router.include_router(execution_worker_router)
api_v1_router.include_router(workspace_router)
api_v1_router.include_router(admin_problems_router)
api_v1_router.include_router(admin_languages_router)
api_v1_router.include_router(mentor_router)
api_v1_router.include_router(verifications_router)
api_v1_router.include_router(learning_router)
api_v1_router.include_router(phase5_learning_router)
api_v1_router.include_router(growth_router)
api_v1_router.include_router(certificates_router)
api_v1_router.include_router(social_router)
api_v1_router.include_router(notifications_router)
api_v1_router.include_router(teacher_announcements_router)
api_v1_router.include_router(teacher_classroom_router)
api_v1_router.include_router(student_classroom_router)
api_v1_router.include_router(admin_knowledge_router)
api_v1_router.include_router(admin_learning_router)
api_v1_router.include_router(admin_overview_router)
api_v1_router.include_router(telemetry_router)
