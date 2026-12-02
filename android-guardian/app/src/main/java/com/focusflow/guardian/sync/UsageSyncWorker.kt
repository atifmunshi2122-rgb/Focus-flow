package com.focusflow.guardian.sync

import android.content.Context
import android.os.Build
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.focusflow.guardian.BuildConfig
import com.focusflow.guardian.auth.FirebaseAuthManager
import com.focusflow.guardian.network.HttpGuardianApiClient
import com.focusflow.guardian.security.EncryptedCredentialStore
import com.focusflow.guardian.usage.AndroidUsageAccessChecker
import com.focusflow.guardian.usage.AndroidUsageStatsCollector
import java.util.concurrent.TimeUnit

class UsageSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val store = EncryptedCredentialStore(applicationContext)
        val authManager = FirebaseAuthManager(applicationContext)
        val accessChecker = AndroidUsageAccessChecker(applicationContext)
        val collector = AndroidUsageStatsCollector(applicationContext, accessChecker)
        val api = HttpGuardianApiClient(BuildConfig.GUARDIAN_API_BASE_URL)
        val coordinator = UsageSyncCoordinator(store, authManager, accessChecker, collector, api)

        val report = coordinator.runSync(
            osVersion = "Android ${Build.VERSION.RELEASE}",
            appVersion = BuildConfig.VERSION_NAME,
            sdkInt = Build.VERSION.SDK_INT
        )

        return when (report.outcome) {
            SyncOutcome.SUCCESS,
            SyncOutcome.PERMISSION_REQUIRED_REPORTED,
            SyncOutcome.UNPAIRED,
            SyncOutcome.REVOKED -> Result.success()
            SyncOutcome.AUTH_REQUIRED -> Result.failure()
            SyncOutcome.RETRY_LATER -> Result.retry()
        }
    }

    companion object {
        private const val PERIODIC_WORK_NAME = "focusflow_guardian_periodic_usage_sync"
        private const val IMMEDIATE_WORK_NAME = "focusflow_guardian_immediate_usage_sync"

        fun schedulePeriodicSync(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .setRequiresBatteryNotLow(true)
                .build()

            val request = PeriodicWorkRequestBuilder<UsageSyncWorker>(6, TimeUnit.HOURS)
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                request
            )
        }

        fun triggerImmediateSync(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = OneTimeWorkRequestBuilder<UsageSyncWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                IMMEDIATE_WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                request
            )
        }

        fun cancelAllSync(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(PERIODIC_WORK_NAME)
            WorkManager.getInstance(context).cancelUniqueWork(IMMEDIATE_WORK_NAME)
        }
    }
}
