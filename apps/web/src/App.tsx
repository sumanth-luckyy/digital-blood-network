import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { ErrorBoundary } from './components/common/ErrorBoundary';

// Layout
import { Navbar } from './components/common/Navbar';
import { Footer } from './components/common/Footer';
import { ProtectedRoute } from './components/common/ProtectedRoute';

// Eagerly loaded entry route
import { LandingPage } from './pages/LandingPage';

// Code-split lazy routes
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const HowItWorksPage = lazy(() => import('./pages/HowItWorksPage').then((m) => ({ default: m.HowItWorksPage })));
const FindBloodPage = lazy(() => import('./pages/FindBloodPage').then((m) => ({ default: m.FindBloodPage })));
const BloodBanksPage = lazy(() => import('./pages/BloodBanksPage').then((m) => ({ default: m.BloodBanksPage })));
const ContactPage = lazy(() => import('./pages/ContactPage').then((m) => ({ default: m.ContactPage })));
const EmergencyMapPage = lazy(() => import('./pages/EmergencyMapPage').then((m) => ({ default: m.EmergencyMapPage })));
const CommandCenterPage = lazy(() => import('./pages/CommandCenterPage').then((m) => ({ default: m.CommandCenterPage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));

// Auth
const LoginPage = lazy(() => import('./pages/auth/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })));

// Donor
const DonorDashboard = lazy(() => import('./pages/donor/DonorDashboard').then((m) => ({ default: m.DonorDashboard })));
const DonorProfilePage = lazy(() => import('./pages/donor/DonorProfilePage').then((m) => ({ default: m.DonorProfilePage })));
const DonorInvitationsPage = lazy(() => import('./pages/donor/DonorInvitationsPage').then((m) => ({ default: m.DonorInvitationsPage })));
const DonorHistoryPage = lazy(() => import('./pages/donor/DonorHistoryPage').then((m) => ({ default: m.DonorHistoryPage })));

// Patient
const PatientDashboard = lazy(() => import('./pages/patient/PatientDashboard').then((m) => ({ default: m.PatientDashboard })));
const NewRequestPage = lazy(() => import('./pages/patient/NewRequestPage').then((m) => ({ default: m.NewRequestPage })));
const RequestDetailPage = lazy(() => import('./pages/patient/RequestDetailPage').then((m) => ({ default: m.RequestDetailPage })));

// Hospital
const HospitalDashboard = lazy(() => import('./pages/hospital/HospitalDashboard').then((m) => ({ default: m.HospitalDashboard })));
const HospitalRequestsPage = lazy(() => import('./pages/hospital/HospitalRequestsPage').then((m) => ({ default: m.HospitalRequestsPage })));
const HospitalRequestDetailPage = lazy(() => import('./pages/hospital/HospitalRequestDetailPage').then((m) => ({ default: m.HospitalRequestDetailPage })));
const HospitalInventoryPage = lazy(() => import('./pages/hospital/HospitalInventoryPage').then((m) => ({ default: m.HospitalInventoryPage })));
const HospitalDonorsPage = lazy(() => import('./pages/hospital/HospitalDonorsPage').then((m) => ({ default: m.HospitalDonorsPage })));

// Blood Bank
const BloodBankDashboard = lazy(() => import('./pages/blood-bank/BloodBankDashboard').then((m) => ({ default: m.BloodBankDashboard })));
const BloodBankInventoryPage = lazy(() => import('./pages/blood-bank/BloodBankInventoryPage').then((m) => ({ default: m.BloodBankInventoryPage })));
const BloodBankTransactionsPage = lazy(() => import('./pages/blood-bank/BloodBankTransactionsPage').then((m) => ({ default: m.BloodBankTransactionsPage })));

// AI Forecasting, Notifications, Admin & Settings
const ForecastPage = lazy(() => import('./pages/forecast/ForecastPage').then((m) => ({ default: m.ForecastPage })));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const AdminOrganizationsPage = lazy(() => import('./pages/admin/AdminOrganizationsPage').then((m) => ({ default: m.AdminOrganizationsPage })));
const AdminAuditLogsPage = lazy(() => import('./pages/admin/AdminAuditLogsPage').then((m) => ({ default: m.AdminAuditLogsPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
});

const RouteLoader: React.FC = () => (
  <div className="min-h-[50vh] flex items-center justify-center">
    <div className="flex flex-col items-center gap-3 text-slate-500 dark:text-slate-400">
      <div className="h-8 w-8 rounded-full border-2 border-slate-300 dark:border-slate-700 border-t-[#C62828] animate-spin" />
      <span className="text-xs font-medium">Loading operational module...</span>
    </div>
  </div>
);

export function AppContent() {
  return (
    <div className="flex flex-col min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 transition-colors">
      <Navbar />
      <main className="flex-1">
        <Suspense fallback={<RouteLoader />}>
          <Routes>
            {/* Public & Command Routes */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/command-center" element={<CommandCenterPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/how-it-works" element={<HowItWorksPage />} />
            <Route path="/find-blood" element={<FindBloodPage />} />
            <Route path="/map" element={<EmergencyMapPage />} />
            <Route path="/emergency-map" element={<EmergencyMapPage />} />
            <Route path="/blood-banks" element={<BloodBanksPage />} />
            <Route path="/contact" element={<ContactPage />} />

            {/* Auth Routes */}
            <Route path="/auth/login" element={<LoginPage />} />
            <Route path="/auth/register" element={<RegisterPage />} />
            <Route path="/auth/forgot-password" element={<ForgotPasswordPage />} />

            {/* Donor Routes */}
            <Route path="/donor/dashboard" element={<ProtectedRoute allowedRoles={['donor', 'admin']}><DonorDashboard /></ProtectedRoute>} />
            <Route path="/donor/profile" element={<ProtectedRoute allowedRoles={['donor', 'admin']}><DonorProfilePage /></ProtectedRoute>} />
            <Route path="/donor/invitations" element={<ProtectedRoute allowedRoles={['donor', 'admin']}><DonorInvitationsPage /></ProtectedRoute>} />
            <Route path="/donor/history" element={<ProtectedRoute allowedRoles={['donor', 'admin']}><DonorHistoryPage /></ProtectedRoute>} />

            {/* Patient Routes */}
            <Route path="/patient/dashboard" element={<ProtectedRoute allowedRoles={['patient', 'hospital_staff', 'admin']}><PatientDashboard /></ProtectedRoute>} />
            <Route path="/patient/new-request" element={<ProtectedRoute allowedRoles={['patient', 'hospital_staff', 'admin']}><NewRequestPage /></ProtectedRoute>} />
            <Route path="/patient/requests/:id" element={<ProtectedRoute allowedRoles={['patient', 'hospital_staff', 'admin']}><RequestDetailPage /></ProtectedRoute>} />

            {/* Hospital Routes */}
            <Route path="/hospital/dashboard" element={<ProtectedRoute allowedRoles={['hospital_staff', 'admin']}><HospitalDashboard /></ProtectedRoute>} />
            <Route path="/hospital/requests" element={<ProtectedRoute allowedRoles={['hospital_staff', 'admin']}><HospitalRequestsPage /></ProtectedRoute>} />
            <Route path="/hospital/requests/:id" element={<ProtectedRoute allowedRoles={['hospital_staff', 'admin']}><HospitalRequestDetailPage /></ProtectedRoute>} />
            <Route path="/hospital/inventory" element={<ProtectedRoute allowedRoles={['hospital_staff', 'admin']}><HospitalInventoryPage /></ProtectedRoute>} />
            <Route path="/hospital/donors" element={<ProtectedRoute allowedRoles={['hospital_staff', 'admin']}><HospitalDonorsPage /></ProtectedRoute>} />

            {/* Blood Bank Routes */}
            <Route path="/blood-bank/dashboard" element={<ProtectedRoute allowedRoles={['blood_bank_staff', 'admin']}><BloodBankDashboard /></ProtectedRoute>} />
            <Route path="/blood-bank/inventory" element={<ProtectedRoute allowedRoles={['blood_bank_staff', 'admin']}><BloodBankInventoryPage /></ProtectedRoute>} />
            <Route path="/blood-bank/transactions" element={<ProtectedRoute allowedRoles={['blood_bank_staff', 'admin']}><BloodBankTransactionsPage /></ProtectedRoute>} />

            {/* AI Demand Forecasting & Notifications */}
            <Route path="/forecast" element={<ForecastPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />

            {/* Admin Routes */}
            <Route path="/admin/dashboard" element={<ProtectedRoute allowedRoles={['admin']}><AdminDashboard /></ProtectedRoute>} />
            <Route path="/admin/organizations" element={<ProtectedRoute allowedRoles={['admin']}><AdminOrganizationsPage /></ProtectedRoute>} />
            <Route path="/admin/audit-logs" element={<ProtectedRoute allowedRoles={['admin']}><AdminAuditLogsPage /></ProtectedRoute>} />

            {/* Settings */}
            <Route path="/settings" element={<SettingsPage />} />

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider>
              <NotificationProvider>
                <BrowserRouter>
                  <AppContent />
                </BrowserRouter>
              </NotificationProvider>
            </AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
